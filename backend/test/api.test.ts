import { createHash, randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { hash } from 'argon2';
import { afterAll, beforeAll, expect, it } from 'vitest';
import type { CreateMpcTlsCaptureResponse } from '@deshmia/shared/api-types';
import { createApp } from '../src/app.ts';
import { seedAdmin } from '../src/auth/staff.ts';
import { decrypt } from '../src/crypto/case-keys.ts';
import { openDb } from '../src/db/index.ts';
import { AppError } from '../src/errors.ts';
import type { Sealer } from '../src/seal/index.ts';

const webhookFixture = JSON.parse(
  readFileSync(new URL('fixtures/webhook.json', import.meta.url), 'utf8'),
);
const telegramPage = readFileSync(new URL('fixtures/telegram-post.html', import.meta.url));
const db = openDb(':memory:');
const masterKey = randomBytes(32);
// Stands in for the M1 sealer (tested in seal.test.ts): records each call, then seals or fails the TSA like §12.5
const sealed: string[] = [];
let tsaUp = true;
const seal: Sealer = async (captureId) => {
  sealed.push(captureId);
  if (!tsaUp) {
    db.prepare('UPDATE captures SET tsa_attempts = tsa_attempts + 1 WHERE id = ?').run(captureId);
    return { status: 'pending' };
  }
  db.prepare("UPDATE captures SET status = 'sealed' WHERE id = ?").run(captureId);
  return { status: 'sealed', sealId: `seal-${captureId}` };
};
const { app, sweep } = createApp({
  db,
  masterKey,
  seal,
  appOrigin: 'http://app.localhost',
  notaryOrigin: 'http://notary.localhost',
  verifyOrigin: 'http://verify.localhost',
  xApiHost: 'x.com',
  // witness/fetch is tested in policy.test.ts
  fetchWitness: async (url) => {
    if (url.includes('blocked')) throw new AppError('WITNESS_HOST_BLOCKED');
    return telegramPage;
  },
  webhookSecret: 'w'.repeat(32),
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
  db.prepare(
    'INSERT INTO caseworkers (id, username, password_hash, created_at) VALUES (?, ?, ?, ?)',
  ).run('cw1', 'ana', await hash('correct horse battery'), new Date().toISOString());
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
  expect(await call('GET', '/auth/me')).toMatchObject({
    status: 200,
    json: { username: 'ana', createdAt: expect.any(String) },
  });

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

it('seals intake from four fields only, and the sweep retries the TSA (SPEC §5.4, §12.5)', async () => {
  const caseId = (
    await call('POST', '/cases', {
      consent: true,
      safety: { sharedPassword: true, hisEmailOrPhone: false, safeNow: true },
    })
  ).json.id;
  const file = {
    mode: 'intake',
    fileSha256: 'a'.repeat(64),
    sizeBytes: 1234,
    mediaType: 'image/png',
    platform: 'whatsapp',
  };
  const post = (body: unknown, id = caseId) => call('POST', `/cases/${id}/captures`, body);

  // A file name, an uppercase hash, an unlisted type, an empty or oversized file
  for (const bad of [
    { ...file, fileName: 'ana.png' },
    { ...file, fileSha256: 'A'.repeat(64) },
    { ...file, mediaType: 'image/gif' },
    { ...file, sizeBytes: 0 },
    { ...file, sizeBytes: 50 * 1024 * 1024 + 1 },
  ]) {
    expect((await post(bad)).json.error.code).toBe('VALIDATION');
  }
  expect((await post(file, 'nope')).json.error.code).toBe('NOT_FOUND');

  const ok = (await post(file)).json;
  expect(ok).toEqual({
    captureId: expect.any(String),
    status: 'sealed',
    rejectReason: null,
    sealId: `seal-${ok.captureId}`,
  });
  const row = db
    .prepare('SELECT mode, target_url, revealed_enc, received_at FROM captures WHERE id = ?')
    .get(ok.captureId) as {
    mode: string;
    target_url: string;
    revealed_enc: Buffer;
    received_at: string;
  };
  expect(row).toMatchObject({ mode: 'intake', target_url: `urn:sha256:${'a'.repeat(64)}` });
  const { wrapped_key } = db.prepare('SELECT wrapped_key FROM cases WHERE id = ?').get(caseId) as {
    wrapped_key: Buffer;
  };
  const stored = decrypt(decrypt(masterKey, wrapped_key, caseId), row.revealed_enc, ok.captureId);
  expect(JSON.parse(stored.toString('utf8'))).toEqual({
    mode: 'intake',
    fields: {
      file_sha256: 'a'.repeat(64),
      size_bytes: 1234,
      media_type: 'image/png',
      platform: 'whatsapp',
    },
    not_revealed: [],
    captured_at: row.received_at,
  });

  // Both TSAs down: pending, never expired; the next sweep seals it.
  // An unreadable row, retried first, neither blocks it nor stops later sweeps
  tsaUp = false;
  const broken = (await post({ ...file, fileSha256: 'c'.repeat(64) })).json;
  db.prepare("UPDATE captures SET revealed_enc = x'00' WHERE id = ?").run(broken.captureId);
  const held = (await post({ ...file, fileSha256: 'b'.repeat(64) })).json;
  expect(held.status).toBe('pending');
  await sweep();
  expect((await call('GET', `/captures/${held.captureId}`)).json.status).toBe('pending');
  tsaUp = true;
  await sweep();
  expect((await call('GET', `/captures/${held.captureId}`)).json.status).toBe('sealed');
  expect((await call('GET', `/captures/${broken.captureId}`)).json.status).toBe('pending');
});

it('seals a public Telegram post in the request, and rejects a missing one (SPEC §5.2, §11.3)', async () => {
  const caseId = (
    await call('POST', '/cases', {
      consent: true,
      safety: { sharedPassword: false, hisEmailOrPhone: false, safeNow: true },
    })
  ).json.id;
  const post = (targetUrl: string) =>
    call('POST', `/cases/${caseId}/captures`, { mode: 'witness', targetUrl });
  const count = () => (db.prepare('SELECT COUNT(*) AS n FROM captures').get() as { n: number }).n;

  expect((await post('https://t.me/durov/575')).json.error.code).toBe('TARGET_URL_INVALID');
  const before = count();
  const blocked = await post('https://t.me/s/blocked/1');
  expect([blocked.status, blocked.json.error.code]).toEqual([400, 'WITNESS_HOST_BLOCKED']);
  expect(count()).toBe(before); // a failed fetch stores nothing

  const ok = (await post('https://t.me/s/durov/575')).json;
  expect(ok).toMatchObject({ status: 'sealed', sealId: `seal-${ok.captureId}` });
  const missing = (await post('https://t.me/s/durov/123')).json;
  expect(missing).toMatchObject({ status: 'rejected', rejectReason: 'POLICY_ID_MISMATCH' });
  const rows = db
    .prepare('SELECT mode, status, revealed_enc FROM captures WHERE id IN (?, ?)')
    .all(ok.captureId, missing.captureId) as {
    mode: string;
    status: string;
    revealed_enc: Buffer | null;
  }[];
  expect(rows.map((r) => [r.mode, r.status, r.revealed_enc === null])).toEqual(
    expect.arrayContaining([
      ['witness', 'sealed', false],
      ['witness', 'rejected', true],
    ]),
  );
});

it('admin from .env, forced password change, invites, roles and deactivation', async () => {
  const signIn = async (username: string, password: string) => {
    cookie = '';
    // Its own client IP, so the earlier tests' logins don't hit the 5/min limit
    const res = await call(
      'POST',
      '/auth/login',
      { username, password },
      { 'X-Forwarded-For': '203.0.113.9' },
    );
    cookie = res.setCookie.split(';')[0]!;
    return res.status;
  };
  expect(await seedAdmin(db, 'boss', 'first password!')).toBe(true);
  expect(await seedAdmin(db, 'other', 'first password!')).toBe(false); // once, while no admin exists

  expect(await signIn('boss', 'first password!')).toBe(204);
  expect((await call('GET', '/cases')).json.error.code).toBe('PASSWORD_CHANGE_REQUIRED');
  expect(
    (await call('POST', '/auth/password', { current: 'wrong', next: 'a'.repeat(12) })).json.error
      .code,
  ).toBe('BAD_CREDENTIALS');
  expect(
    (await call('POST', '/auth/password', { current: 'first password!', next: 'boss password 2' }))
      .status,
  ).toBe(204);
  expect((await call('GET', '/auth/me')).json).toMatchObject({ username: 'boss', role: 'admin' });
  const bossCookie = cookie;

  const { token } = (await call('POST', '/invites', { role: 'caseworker' })).json;
  cookie = '';
  const join = (username: string) =>
    call('POST', '/invites/accept', { token, username, password: 'new colleague' });
  expect((await join('ana')).json.error.code).toBe('USERNAME_TAKEN');
  const joined = await join('mira');
  expect(joined.status).toBe(204);
  expect((await join('mira2')).json.error.code).toBe('INVITE_INVALID'); // single use

  cookie = joined.setCookie.split(';')[0]!;
  expect((await call('GET', '/auth/me')).json.role).toBe('caseworker');
  expect((await call('GET', '/staff')).json.error.code).toBe('FORBIDDEN');
  expect((await call('POST', '/invites', { role: 'admin' })).json.error.code).toBe('FORBIDDEN');
  const miraCookie = cookie;

  cookie = bossCookie;
  const { staff } = (await call('GET', '/staff')).json as {
    staff: { id: string; username: string }[];
  };
  const id = (name: string) => staff.find((s) => s.username === name)!.id;
  expect((await call('POST', `/staff/${id('boss')}/deactivate`, {})).json.error.code).toBe(
    'LAST_ADMIN',
  );
  expect((await call('POST', `/staff/${id('mira')}/deactivate`, {})).status).toBe(204);
  cookie = miraCookie;
  expect((await call('GET', '/cases')).status).toBe(401); // her session ended
  expect(await signIn('mira', 'new colleague')).toBe(401);
});

it('her access: a code, a lock after 5 wrong tries, a browser-only session, her own case only (SPEC §5.5)', async () => {
  // A staff session made directly: the staff sign-in limit is spent by the tests above
  const sid = randomBytes(32).toString('base64url');
  db.prepare(
    "INSERT INTO sessions (id_hash, caseworker_id, created_at, expires_at) VALUES (?, 'cw1', ?, '2999-01-01T00:00:00.000Z')",
  ).run(createHash('sha256').update(sid).digest('hex'), new Date().toISOString());
  cookie = `deshmia_sid=${sid}`;
  const newCase = async () =>
    (
      await call('POST', '/cases', {
        consent: true,
        safety: { sharedPassword: false, hisEmailOrPhone: false, safeNow: true },
      })
    ).json as { id: string; code: string };
  const mine = await newCase();
  const other = await newCase();
  const access = async () => (await call('GET', `/cases/${mine.id}`)).json.clientAccess;
  expect(await access()).toEqual({ status: 'none', createdAt: null, downloadsAllowed: false });

  const issue = async () => (await call('POST', `/cases/${mine.id}/client-code`, {})).json.code;
  const first: string = await issue();
  expect(first).toMatch(new RegExp(`^${mine.code}-[2-9A-Z]{4}-[2-9A-Z]{4}$`));
  expect((await access()).status).toBe('active');
  // Her requests carry only her own cookie (at most 5 sign-ins a minute per IP)
  const signIn = (code: string) => call('POST', '/client/login', { code }, { Cookie: '' });
  const as = (c: string, method: string, path: string, body?: unknown) =>
    call(method, path, body, { Cookie: c });

  expect((await signIn(`${mine.code}-2222-2222`)).json.error.code).toBe('CLIENT_CODE_INVALID');
  db.prepare('UPDATE client_codes SET failed = 4 WHERE case_id = ?').run(mine.id);
  expect((await signIn(`${mine.code}-2222-2222`)).status).toBe(401); // the 5th wrong try locks it
  expect((await access()).status).toBe('locked');
  expect((await signIn(first)).json.error.code).toBe('CLIENT_CODE_INVALID'); // even the right code

  // A new code unlocks; typed in lower case with spaces, it still works
  const code: string = await issue();
  const ok = await signIn(` ${code.toLowerCase()} `);
  expect(ok.status).toBe(204);
  expect(ok.setCookie).toMatch(/^deshmia_cid=[A-Za-z0-9_-]{43};.*HttpOnly.*SameSite=Strict/);
  expect(ok.setCookie).not.toMatch(/Max-Age|Expires/); // ends with the browser
  const her = ok.setCookie.split(';')[0]!;

  // One sealed record in each case; she sees and reaches only hers
  db.prepare(
    "INSERT INTO signing_keys (key_id, public_jwk, thumbprint, created_at) VALUES ('k-test', '{}', 't', ?)",
  ).run(new Date().toISOString());
  const sealIn = (caseId: string, n: number) => {
    const now = new Date().toISOString();
    db.prepare(
      "INSERT INTO captures (id, case_id, mode, target_url, status, created_at) VALUES (?, ?, 'intake', 'urn:sha256:x', 'sealed', ?)",
    ).run(`cap-${n}`, caseId, now);
    db.prepare(
      `INSERT INTO seals (id, capture_id, protocol_no, manifest_jcs, manifest_sha256, signature_b64,
         key_id, tsa_name, tsa_response_b64, tsa_gen_time, created_at)
       VALUES (?, ?, ?, 'x', 'h', 's', 'k-test', 'tsa', 'r', ?, ?)`,
    ).run(`seal-${n}`, `cap-${n}`, `2026/11/900${n}`, now, now);
  };
  sealIn(mine.id, 1);
  sealIn(other.id, 2);
  const herCase = (await as(her, 'GET', '/client/case')).json;
  expect(herCase).toMatchObject({ downloadsAllowed: false, records: [{ sealId: 'seal-1' }] });
  expect(herCase.records).toHaveLength(1);
  expect((await as(her, 'GET', '/client/seals/seal-2')).status).toBe(404);
  expect((await as(her, 'GET', '/client/seals/seal-1/bundle')).status).toBe(403); // downloads off
  expect((await call('POST', `/cases/${mine.id}/client-downloads`, { allowed: true })).status).toBe(
    204,
  );
  expect((await as(her, 'GET', '/client/seals/seal-2/bundle')).status).toBe(404);
  expect((await access()).downloadsAllowed).toBe(true);

  // Her cookie opens nothing of the staff's, and the staff cookie nothing of hers
  expect((await as(her, 'GET', '/cases')).status).toBe(401);
  expect((await call('GET', '/client/case')).status).toBe(401);

  // 15 idle minutes end her session
  db.prepare("UPDATE client_sessions SET seen_at = '2000-01-01T00:00:00.000Z'").run();
  expect((await as(her, 'GET', '/client/case')).status).toBe(401);

  // Cancelling the code ends her session at once
  const again = (await signIn(code)).setCookie.split(';')[0]!;
  expect((await as(again, 'GET', '/client/case')).status).toBe(200);
  expect((await call('POST', `/cases/${mine.id}/client-code/cancel`, {})).status).toBe(204);
  expect((await as(again, 'GET', '/client/case')).status).toBe(401);
  expect((await access()).status).toBe('none');

  // The audit log holds IDs only, never her code (invariant 4)
  const log = JSON.stringify(db.prepare('SELECT * FROM audit_log').all());
  expect(log).not.toContain(code.slice(8));
  expect(log).toContain('client.code.locked');
});

it('her file and link reach the case, her danger alert reaches every staff screen (SPEC §5.6)', async () => {
  const caseId = (
    await call('POST', '/cases', {
      consent: true,
      safety: { sharedPassword: false, hisEmailOrPhone: false, safeNow: true },
    })
  ).json.id as string;
  expect(
    (await call('POST', `/cases/${caseId}/settings`, { under18: true, country: 'MK' })).status,
  ).toBe(204);
  const detail = async () => (await call('GET', `/cases/${caseId}`)).json;
  expect(await detail()).toMatchObject({ under18: true, country: 'MK', fromHer: [] });

  // Her session, made directly: the client sign-in limit is spent by the test above
  const sid = randomBytes(32).toString('base64url');
  const now = new Date().toISOString();
  db.prepare(
    "INSERT INTO client_sessions (id_hash, case_id, created_at, seen_at, expires_at) VALUES (?, ?, ?, ?, '2999-01-01T00:00:00.000Z')",
  ).run(createHash('sha256').update(sid).digest('hex'), caseId, now, now);
  const her = `deshmia_cid=${sid}`;
  const as = (method: string, path: string, body?: unknown) =>
    call(method, path, body, { Cookie: her });
  // No verified number for North Macedonia yet: the button falls back to 112 (SPEC §23)
  expect((await as('GET', '/client/case')).json.emergencyNumber).toBe('112');

  // A screenshot: sealed at once, stored encrypted, opened by the caseworker
  const png = Buffer.from('89504e470d0a1a0a-not-really-a-png', 'utf8');
  const send = (type: string, body: Buffer) =>
    fetch(`${base}/client/uploads/file`, {
      method: 'POST',
      headers: { 'Content-Type': type, Cookie: her },
      body,
    });
  expect((await send('image/gif', png)).status).toBe(400);
  const before = sealed.length;
  expect((await send('image/png', png)).status).toBe(204);
  expect(sealed.length).toBe(before + 1); // it reached the sealer
  const [file] = (await detail()).fromHer;
  expect(file).toMatchObject({
    kind: 'file',
    mediaType: 'image/png',
    sizeBytes: png.length,
    url: null,
    openedAt: null,
  });
  const stored = db.prepare('SELECT body_enc FROM client_uploads WHERE id = ?').get(file.id) as {
    body_enc: Buffer;
  };
  expect(stored.body_enc.includes(png)).toBe(false);
  const opened = await fetch(`${base}/cases/${caseId}/uploads/${file.id}/file`, {
    headers: { Cookie: cookie },
  });
  expect(opened.headers.get('content-security-policy')).toContain('sandbox');
  expect(Buffer.from(await opened.arrayBuffer()).equals(png)).toBe(true);
  expect((await as('GET', `/cases/${caseId}/uploads/${file.id}/file`)).status).toBe(401); // not with her cookie

  // A link: stored with a platform guess; only http(s)
  expect((await as('POST', '/client/uploads/link', { url: 'javascript:alert(1)' })).status).toBe(
    400,
  );
  expect(
    (await as('POST', '/client/uploads/link', { url: 'https://mobile.x.com/a/status/1' })).status,
  ).toBe(204);
  const link = (await detail()).fromHer.find((u: { kind: string }) => u.kind === 'link');
  expect(link).toMatchObject({ url: 'https://mobile.x.com/a/status/1', platform: 'x' });
  // The caseworker organizes and seals the link: its exact address, once (M10c)
  const act = (id: string, body: unknown) => call('POST', `/cases/${caseId}/uploads/${id}`, body);
  expect((await act(link.id, { action: 'source', source: 'whatsapp' })).status).toBe(204);
  expect((await act(link.id, { action: 'source', source: 'myspace' })).status).toBe(400);
  expect((await act(link.id, { action: 'checked' })).status).toBe(204);
  const linkSeal = await call('POST', `/cases/${caseId}/uploads/${link.id}/seal`, {});
  expect(linkSeal.json.status).toBe('sealed');
  expect((await call('POST', `/cases/${caseId}/uploads/${link.id}/seal`, {})).status).toBe(400);
  expect((await call('POST', `/cases/${caseId}/uploads/${file.id}/seal`, {})).status).toBe(404); // files are sealed on arrival
  const linkHash = createHash('sha256').update('https://mobile.x.com/a/status/1').digest('hex');
  const linkCapture = db
    .prepare(
      'SELECT p.mode, p.target_url FROM client_uploads u JOIN captures p ON p.id = u.capture_id WHERE u.id = ?',
    )
    .get(link.id);
  expect(linkCapture).toEqual({ mode: 'intake', target_url: `urn:sha256:${linkHash}` });
  expect((await detail()).fromHer.find((u: { id: string }) => u.id === link.id)).toMatchObject({
    source: 'whatsapp',
    checkedAt: expect.any(String),
  });
  expect(
    (await call('POST', `/cases/${caseId}/uploads/${link.id}`, { action: 'done' })).status,
  ).toBe(204);
  expect(
    (await call('POST', `/cases/${caseId}/uploads/${file.id}`, { action: 'delete' })).status,
  ).toBe(204);
  expect((await detail()).fromHer).toMatchObject([{ id: link.id, doneAt: expect.any(String) }]);

  // Danger: the alert at once, her location right after; staff see it, she can't read alerts
  const { id } = (await as('POST', '/client/alert', {})).json;
  const where = { lat: 41.9981, lng: 21.4254, accuracy: 30 };
  expect((await as('POST', `/client/alert/${id}/location`, where)).status).toBe(204);
  expect((await as('GET', '/alerts')).status).toBe(401);
  const alert = (await call('GET', '/alerts')).json.alerts.find((a: { id: string }) => a.id === id);
  expect(alert).toMatchObject({ caseId, location: where, seenAt: null });
  expect((await call('POST', `/alerts/${id}/seen`, {})).status).toBe(204);
  // Kept 7 days, then the sweep deletes it
  db.prepare("UPDATE danger_alerts SET created_at = '2000-01-01T00:00:00.000Z' WHERE id = ?").run(
    id,
  );
  await sweep();
  expect((await call('GET', '/alerts')).json.alerts.some((a: { id: string }) => a.id === id)).toBe(
    false,
  );
});
