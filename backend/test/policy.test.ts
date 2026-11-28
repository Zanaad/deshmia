import { readFileSync } from 'node:fs';
import type { LookupFunction } from 'node:net';
import { Agent, MockAgent } from 'undici';
import { expect, it } from 'vitest';
import type { WebhookPayload } from '@deshmia/shared/api-types';
import type { AppError } from '../src/errors.ts';
import { checkWitness } from '../src/policy/witness.ts';
import { checkXPost } from '../src/policy/x-post.ts';
import { guardedLookup, witnessFetcher } from '../src/witness/fetch.ts';
import { parseTranscript } from '../src/webhook/transcript.ts';

const fixture = JSON.parse(
  readFileSync(new URL('fixtures/webhook.json', import.meta.url), 'utf8'),
) as WebhookPayload;
const xPost = readFileSync(new URL('fixtures/x-post-response.json', import.meta.url), 'utf8');
const z = (n: number) => '\0'.repeat(n);
const SENT = `GET /i/api/graphql/abc/TweetResultByRestId?v=1 HTTP/1.1\r\nHost: api.x.com\r\n${z(40)}`;
const recvOf = (status: string, body: string, chunked = false) =>
  `HTTP/1.1 ${status}\r\ndate: Sat, 28 Nov 2026 14:03:19 GMT\r\n${z(300)}content-type: application/json\r\n` +
  (chunked ? 'transfer-encoding: chunked\r\n' : '') +
  `${z(120)}${body}`;
const payload = (sent: string, recv: string, server = 'api.x.com'): WebhookPayload => ({
  server_name: server,
  session: { id: 's1', captureToken: 't' },
  transcript: {
    sent,
    recv,
    sent_length: Buffer.byteLength(sent),
    recv_length: Buffer.byteLength(recv),
  },
});

it('parses the real webhook.json, zeroed header runs and chunked bodies', () => {
  const real = parseTranscript(
    fixture.transcript.sent,
    fixture.transcript.recv,
    fixture.transcript.recv_length,
  )!;
  expect(real).toMatchObject({
    method: 'GET',
    target: '/1.1/account/settings.json',
    host: null,
    status: 200,
  });
  expect(real.headers).toEqual({ date: 'Thu, 26 Nov 2026 20:47:24 GMT' });
  expect(real.body).toBeNull(); // only "screen_name" is revealed, the rest of the body is zeroed

  const plain = parseTranscript(
    SENT,
    recvOf('200 OK', '{"a":"ë"}'),
    Buffer.byteLength(recvOf('200 OK', '{"a":"ë"}')),
  )!;
  expect(plain).toMatchObject({ host: 'api.x.com', status: 200 });
  expect(plain.headers['content-type']).toBe('application/json');
  expect(plain.body?.toString()).toBe('{"a":"ë"}');

  const chunked = recvOf('200 OK', '4\r\n{"a"\r\n4\r\n:"b}\r\n0\r\n\r\n', true);
  expect(parseTranscript(SENT, chunked, chunked.length)!.body?.toString()).toBe('{"a":"b}');
  const open = 'HTTP/1.1 200 OK\r\ncontent-type: a\r\n\r\n{"b":1}';
  expect(parseTranscript(SENT, open, open.length)!.body?.toString()).toBe('{"b":1}');
  // A lossy-decoded transcript has no exact body
  const lossy = recvOf('200 OK', '{"a":1}');
  expect(parseTranscript(SENT, lossy, lossy.length + 1)!.body).toBeNull();
});

it('turns the real X post into manifest content, and rejects with the first failing code', () => {
  const POST = 'https://x.com/viewsoff/status/2125958718936248761';
  const sent = `GET /i/api/graphql/q/TweetResultByRestId?variables=${encodeURIComponent('{"tweetId":"2125958718936248761"}')} HTTP/1.1\r\nHost: x.com\r\n${z(40)}`;
  const check = (p: WebhookPayload, url = POST) => {
    const r = checkXPost(p, 'x.com', url);
    return 'code' in r ? r.code : r.content;
  };
  const real = check(payload(sent, recvOf('200 OK', xPost), 'x.com'));
  expect(real).toMatchObject({
    server_name: 'x.com',
    response: { status: 200, headers: { 'content-type': 'application/json' } },
    fields: {
      post_id: '2125958718936248761',
      author_handle: 'viewsoff',
      full_text: 'Snowfall ❄️ https://t.co/nupL03hWgU',
      in_reply_to_id: null,
    },
  });
  expect((real as { fields: { media_urls: string[] } }).fields.media_urls).toEqual([
    expect.stringMatching(/^https:\/\/video\.twimg\.com\/.+\.mp4/),
  ]);

  const ok = (body: string) => payload(sent, recvOf('200 OK', body), 'x.com');
  expect(check(ok('{"data":{}}'))).toBe('POLICY_MISSING_FIELD');
  expect(check(ok(xPost), 'https://x.com/a/status/1')).toBe('POLICY_ID_MISMATCH');
  expect(check(payload(SENT, recvOf('200 OK', xPost), 'x.com'))).toBe('POLICY_ID_MISMATCH'); // request names no post
  expect(check(fixture)).toBe('POLICY_ID_MISMATCH'); // api.x.com, not x.com
  expect(check({ ...fixture, server_name: 'x.com' })).toBe('POLICY_BODY_NOT_JSON'); // partly revealed body
  expect(checkXPost(ok(xPost), undefined, POST)).toEqual({ code: 'POLICY_ID_MISMATCH' });
  expect(check(payload(sent, recvOf('404 Not Found', '{}'), 'x.com'))).toBe('POLICY_STATUS');
  for (const s of ['auth_token=1', 'CT0=1', 'Cookie: a', 'authorization: b', 'X-CSRF-Token: c']) {
    expect(check(payload(sent + s, recvOf('200 OK', xPost), 'x.com'))).toBe(
      'POLICY_FORBIDDEN_CONTENT',
    );
    expect(check(ok(`{"t":"${s}"}`))).toBe('POLICY_FORBIDDEN_CONTENT');
  }
});

// The real t.me/s/durov/575 page; the verifier's test expects the same fields (verifyBundle.test.ts)
const telegramPage = readFileSync(new URL('fixtures/telegram-post.html', import.meta.url));
const DUROV_575 = {
  channel: 'durov',
  post_id: '575',
  author_name: 'Pavel Durov',
  posted_at: '2026-11-27T23:00:04+00:00',
  post_text:
    "🚨 iPhone users are being hacked on a massive scale.\n\nIf your iOS is even slightly outdated, all your data is at risk.\n\nJust opening a website can be enough to get you hacked.\n\nWe're sending this warning to all our users on older iOS versions:",
};

it('reads only the requested Telegram post, and rejects a missing post or text (SPEC §11.3)', () => {
  const ok = checkWitness('https://t.me/s/durov/575', telegramPage);
  expect('content' in ok && ok.content).toMatchObject({
    mode: 'witness',
    request: { method: 'GET', url: 'https://t.me/s/durov/575' },
    fields: { ...DUROV_575, media_urls: [expect.stringMatching(/^https:\/\/cdn4\.telesco\.pe\//)] },
  });
  expect(checkWitness('https://t.me/s/durov/123', telegramPage)).toEqual({
    code: 'POLICY_ID_MISMATCH',
  });
  const noText = Buffer.from(
    '<div data-post="durov/9"><a class="tgme_widget_message_owner_name">P</a></div>',
  );
  expect(checkWitness('https://t.me/s/durov/9', noText)).toEqual({ code: 'POLICY_MISSING_FIELD' });
});

it('witness fetch blocks internal IPs, off-list redirects, big bodies and slow servers (SPEC §14)', async () => {
  const resolveTo =
    (ip: string): LookupFunction =>
    (_host, _options, callback) =>
      callback(null, ip, ip.includes(':') ? 6 : 4);
  const lookupError = (ip: string) =>
    new Promise((done) =>
      guardedLookup(resolveTo(ip))('t.me', {}, (err) => done(err && (err as AppError).code)),
    );
  for (const ip of ['127.0.0.1', '169.254.169.254', '10.0.0.1', '::ffff:127.0.0.1', 'fd00::1']) {
    expect(await lookupError(ip)).toBe('WITNESS_HOST_BLOCKED');
  }
  expect(await lookupError('149.154.167.99')).toBeNull();
  // Through a real connection: the blocked lookup surfaces as WITNESS_HOST_BLOCKED
  const real = new Agent({ connect: { lookup: guardedLookup(resolveTo('127.0.0.1')) } });
  const code = (p: Promise<unknown>) =>
    p.then(
      () => 'ok',
      (e: AppError) => e.code,
    );
  expect(await code(witnessFetcher(['t.me'], real)('https://t.me/s/durov/575'))).toBe(
    'WITNESS_HOST_BLOCKED',
  );

  const mock = new MockAgent();
  mock.disableNetConnect();
  const tme = mock.get('https://t.me');
  tme.intercept({ path: '/s/a/1' }).reply(302, '', { headers: { location: '/s/a/2' } });
  tme.intercept({ path: '/s/a/2' }).reply(200, 'page');
  tme
    .intercept({ path: '/s/b/1' })
    .reply(302, '', { headers: { location: 'https://evil.example/' } });
  tme.intercept({ path: '/s/c/1' }).reply(200, Buffer.alloc(2 * 1024 * 1024 + 1));
  tme.intercept({ path: '/s/d/1' }).reply(200, 'late').delay(500);
  tme.intercept({ path: '/s/e/1' }).reply(404, '');
  const fetchWitness = witnessFetcher(['t.me'], mock, 100);
  expect((await fetchWitness('https://t.me/s/a/1')).toString()).toBe('page');
  expect(await code(fetchWitness('https://t.me/s/b/1'))).toBe('WITNESS_HOST_BLOCKED');
  expect(await code(fetchWitness('https://evil.example/s/b/1'))).toBe('WITNESS_HOST_BLOCKED');
  for (const path of ['c', 'd', 'e']) {
    expect(await code(fetchWitness(`https://t.me/s/${path}/1`))).toBe('WITNESS_FETCH_FAILED');
  }
});
