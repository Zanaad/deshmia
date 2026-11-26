import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { hash } from 'argon2';
import { afterAll, beforeAll, expect, it } from 'vitest';
import type { CreateMpcTlsCaptureResponse } from '@deshmia/shared/api-types';
import { createApp } from '../src/app.ts';
import { decrypt } from '../src/crypto/case-keys.ts';
import { openDb } from '../src/db/index.ts';

const webhookFixture = JSON.parse(
  readFileSync(new URL('fixtures/webhook.json', import.meta.url), 'utf8'),
);
const sealed: string[] = [];
const db = openDb(':memory:');
const masterKey = randomBytes(32);
const { app } = createApp({
  db,
  masterKey,
  appOrigin: 'http://app.localhost',
  notaryOrigin: 'http://notary.localhost',
  xApiHost: 'x.com',
  webhookSecret: 'w'.repeat(32),
  // Records what reaches the sealer; sealing itself is covered in seal.test.ts
  seal: async (captureId: string) => {
    sealed.push(captureId);
    return { status: 'pending' };
  },
  production: false,
  logLevel: 'silent',
});
let server: Server;
let base = '';
let cookie = '';

async function call(
  method: string,
  path: string,
  body?: unknown,
  headers: Record<string, string> = {},
) {
  const res = await fetch(base + path, {
    method,
    headers: { 'Content-Type': 'application/json', Cookie: cookie, ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  return {
    status: res.status,
    setCookie: res.headers.get('set-cookie') ?? '',
    json: res.headers.get('content-type')?.includes('json') ? JSON.parse(text) : undefined,
  };
}
const gate = async (uri: string) =>
  (await call('GET', '/auth/capture-token', undefined, { 'X-Forwarded-Uri': uri })).status;
const expireToken = (captureId: string) =>
  db
    .prepare(
      "UPDATE capture_tokens SET expires_at = '2000-01-01T00:00:00.000Z' WHERE capture_id = ?",
    )
    .run(captureId);

beforeAll(async () => {
  db.prepare('INSERT INTO caseworkers VALUES (?, ?, ?, ?)').run(
    'cw1',
    'ana',
    await hash('correct horse battery'),
    new Date().toISOString(),
  );
  server = app.listen(0);
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => {
  server.close();
});

it('logs in with a hashed session cookie, refuses bad credentials, and ends sessions', async () => {
  const bad = await call('POST', '/auth/login', { username: 'ana', password: 'wrong' });
  expect(bad).toMatchObject({
    status: 401,
    json: { error: { code: 'BAD_CREDENTIALS', messageKey: 'errors.badCredentials', details: {} } },
  });
  expect((await call('POST', '/auth/login', { username: 'nobody', password: 'x' })).status).toBe(
    401,
  );
  expect((await call('POST', '/auth/login', { username: 'ana' })).json.error).toMatchObject({
    code: 'VALIDATION',
    details: { fields: ['password'] },
  });

  const ok = await call('POST', '/auth/login', {
    username: 'ana',
    password: 'correct horse battery',
  });
  expect(ok.status).toBe(204);
  expect(ok.setCookie).toMatch(/^deshmia_sid=[A-Za-z0-9_-]{43};.*HttpOnly.*SameSite=Strict/);
  cookie = ok.setCookie.split(';')[0]!;
  const sid = cookie.split('=')[1]!;
  // Only the SHA-256 of the cookie is stored
  expect(db.prepare('SELECT COUNT(*) AS n FROM sessions WHERE id_hash = ?').get(sid)).toEqual({
    n: 0,
  });
  expect(await call('GET', '/auth/me')).toMatchObject({ status: 200, json: { username: 'ana' } });

  // Expired and logged-out sessions are refused
  db.prepare("UPDATE sessions SET expires_at = '2000-01-01T00:00:00.000Z'").run();
  expect((await call('GET', '/auth/me')).json.error.code).toBe('UNAUTHENTICATED');
  db.prepare("UPDATE sessions SET expires_at = '2999-01-01T00:00:00.000Z'").run();
  expect((await call('POST', '/auth/logout')).status).toBe(204);
  expect((await call('GET', '/auth/me')).status).toBe(401);
  cookie = (
    await call('POST', '/auth/login', { username: 'ana', password: 'correct horse battery' })
  ).setCookie.split(';')[0]!;
});

it('creates cases with a wrapped key and the recommended mode, and lists them', async () => {
  expect(
    (
      await call('POST', '/cases', {
        consent: false,
        safety: { sharedPassword: false, hisEmailOrPhone: false, safeNow: true },
      })
    ).status,
  ).toBe(400);
  const safe = await call('POST', '/cases', {
    consent: true,
    safety: { sharedPassword: false, hisEmailOrPhone: false, safeNow: true },
  });
  const risky = await call('POST', '/cases', {
    consent: true,
    safety: { sharedPassword: true, hisEmailOrPhone: false, safeNow: true },
  });
  expect(safe.json).toMatchObject({
    code: expect.stringMatching(/^PR-[23456789ABCDEFGHJKMNPQRSTVWXYZ]{4}$/),
    recommendedMode: 'mpc-tls',
  });
  expect(risky.json.recommendedMode).toBe('defer');

  const { wrapped_key } = db
    .prepare('SELECT wrapped_key FROM cases WHERE id = ?')
    .get(safe.json.id) as { wrapped_key: Buffer };
  expect(decrypt(masterKey, wrapped_key, safe.json.id)).toHaveLength(32);
  expect(() => decrypt(masterKey, wrapped_key, risky.json.id)).toThrow();

  const list = await call('GET', '/cases');
  expect(list.json.cases).toHaveLength(2);
  expect(list.json.cases[0]).toMatchObject({
    sealCount: 0,
    lastSealAt: null,
    lastProtocolNo: null,
  });
  expect((await call('GET', `/cases/${safe.json.id}`)).json).toMatchObject({
    code: safe.json.code,
    captures: [],
  });
  expect((await call('GET', '/cases/nope')).json.error.code).toBe('NOT_FOUND');
});

it('gates the verifier per SPEC §7: session once, then verifier and proxy, until consumed or expired', async () => {
  const caseId = (
    await call('POST', '/cases', {
      consent: true,
      safety: { sharedPassword: false, hisEmailOrPhone: false, safeNow: true },
    })
  ).json.id;
  const capture = (url: string) =>
    call('POST', `/cases/${caseId}/captures`, { mode: 'mpc-tls', targetUrl: url });

  expect((await capture('https://x.com/a/status/1/photo')).json.error.code).toBe(
    'TARGET_URL_INVALID',
  );
  const created = (await capture('https://x.com/some_user/status/1861234567890123456'))
    .json as CreateMpcTlsCaptureResponse;
  const { token, captureId } = created;
  expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
  expect(created.verifierUrl).toBe(`http://notary.localhost/t/${token}`);
  expect(created.proxyUrl).toBe(`ws://notary.localhost/t/${token}/proxy?token=x.com`);
  expect((await call('GET', `/captures/${captureId}`)).json).toEqual({
    status: 'pending',
    rejectReason: null,
    sealId: null,
  });

  const t = `/t/${token}`;
  expect(await gate(`${t}/verifier?sessionId=1`)).toBe(401); // before session
  expect(await gate(`${t}/proxy?token=x.com`)).toBe(401);
  expect(await gate(`${t}/session`)).toBe(200);
  expect(await gate(`${t}/session`)).toBe(401); // session only once
  expect(await gate(`${t}/verifier?sessionId=1`)).toBe(200);
  expect(await gate(`${t}/proxy?token=x.com`)).toBe(200);
  expect(await gate(`${t}/proxy?token=evil.example`)).toBe(401); // no open relay
  expect(await gate(`${t}/proxy`)).toBe(401);
  expect(await gate(`/t/${'A'.repeat(43)}/session`)).toBe(401); // unknown token
  expect(await gate(`${t}/other`)).toBe(401);
  expect(await gate('')).toBe(401);

  // The webhook: secret required, token consumed whatever the result, never twice
  const hook = (captureToken: string, secret = 'w'.repeat(32)) =>
    call(
      'POST',
      '/internal/webhook',
      { ...webhookFixture, session: { id: 'v1', captureToken } },
      { 'X-Deshmia-Webhook-Secret': secret },
    );
  expect((await hook(token, 'x'.repeat(32))).status).toBe(401);
  expect((await hook('A'.repeat(43))).status).toBe(404);
  expect((await hook(token)).status).toBe(200);
  expect((await call('GET', `/captures/${captureId}`)).json).toEqual({
    status: 'rejected',
    rejectReason: 'POLICY_ID_MISMATCH', // the fixture comes from api.x.com, this app expects x.com
    sealId: null,
  });
  expect((await hook(token)).status).toBe(404);
  expect(await gate(`${t}/verifier?sessionId=1`)).toBe(401);

  // A passing capture reaches the sealer, its content stored only encrypted
  const post = (await capture('https://x.com/viewsoff/status/2125958718936248761'))
    .json as CreateMpcTlsCaptureResponse;
  const xPost = readFileSync(new URL('fixtures/x-post-response.json', import.meta.url), 'utf8');
  const sent = `GET /i/api/graphql/q/TweetResultByRestId?variables=${encodeURIComponent('{"tweetId":"2125958718936248761"}')} HTTP/1.1\r\n`;
  const recv = `HTTP/1.1 200 OK\r\ncontent-type: application/json\r\n${'\0'.repeat(50)}${xPost}`;
  const passing = {
    server_name: 'x.com',
    session: { id: 'v2', captureToken: post.token },
    transcript: {
      sent,
      recv,
      sent_length: Buffer.byteLength(sent),
      recv_length: Buffer.byteLength(recv),
    },
  };
  const ok = await call('POST', '/internal/webhook', passing, {
    'X-Deshmia-Webhook-Secret': 'w'.repeat(32),
  });
  expect(ok.status).toBe(200);
  expect(sealed).toEqual([post.captureId]);
  const stored = db
    .prepare('SELECT revealed_enc FROM captures WHERE id = ?')
    .get(post.captureId) as { revealed_enc: Buffer };
  expect(stored.revealed_enc.includes('Snowfall')).toBe(false);
  expect(await gate(`${t}/proxy?token=x.com`)).toBe(401);

  // Expired: no session, and the capture reads as expired
  const second = (await capture('https://twitter.com/b/status/2'))
    .json as CreateMpcTlsCaptureResponse;
  expireToken(second.captureId);
  expect(await gate(`/t/${second.token}/session`)).toBe(401);
  expect((await call('GET', `/captures/${second.captureId}`)).json.status).toBe('expired');

  // Abandoned: the token is consumed too
  const third = (await capture('https://x.com/c/status/3')).json as CreateMpcTlsCaptureResponse;
  expect(
    (await call('POST', `/captures/${third.captureId}/abandon`, { reason: 'plugin failed' }))
      .status,
  ).toBe(204);
  expect((await call('GET', `/captures/${third.captureId}`)).json.status).toBe('abandoned');
  expect(await gate(`/t/${third.token}/session`)).toBe(401);

  // Without X_API_HOST the proxy never opens (M4 sets it)
  const fourth = (await capture('https://x.com/d/status/4')).json as CreateMpcTlsCaptureResponse;
  const { captureTokens } = await import('../src/captures/tokens.ts');
  const noHost = captureTokens(db, undefined);
  expect(noHost.check(`/t/${fourth.token}/session`)).toBe(true);
  expect(noHost.check(`/t/${fourth.token}/proxy?token=x.com`)).toBe(false);
});
