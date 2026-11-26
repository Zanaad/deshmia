import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import type { WebhookPayload } from '@deshmia/shared/api-types';
import { checkXPost } from '../src/policy/x-post.ts';
import { parseTranscript } from '../src/webhook/transcript.ts';

const fixture = JSON.parse(
  readFileSync(new URL('fixtures/webhook.json', import.meta.url), 'utf8'),
) as WebhookPayload;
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

it('rejects with the first failing SPEC §11.2 code', () => {
  const ok = recvOf('200 OK', '{"data":{}}');
  expect(checkXPost(payload(SENT, ok), 'api.x.com')).toBe('POLICY_MISSING_FIELD'); // fields: M4
  expect(checkXPost(fixture, 'api.x.com')).toBe('POLICY_BODY_NOT_JSON'); // partly revealed body
  expect(checkXPost(payload(SENT, ok, 'evil.example'), 'api.x.com')).toBe('POLICY_ID_MISMATCH');
  expect(checkXPost(payload(SENT, ok), undefined)).toBe('POLICY_ID_MISMATCH');
  expect(checkXPost(payload(SENT, recvOf('404 Not Found', '{}')), 'api.x.com')).toBe(
    'POLICY_STATUS',
  );
  for (const s of ['auth_token=1', 'CT0=1', 'Cookie: a', 'authorization: b', 'X-CSRF-Token: c']) {
    expect(checkXPost(payload(SENT + s, ok), 'api.x.com')).toBe('POLICY_FORBIDDEN_CONTENT');
    expect(checkXPost(payload(SENT, recvOf('200 OK', `{"t":"${s}"}`)), 'api.x.com')).toBe(
      'POLICY_FORBIDDEN_CONTENT',
    );
  }
});
