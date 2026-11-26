import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import type { WebhookPayload } from '@deshmia/shared/api-types';
import { checkXPost } from '../src/policy/x-post.ts';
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
