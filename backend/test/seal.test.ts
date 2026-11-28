import { execFileSync } from 'node:child_process';
import { createPublicKey, generateKeyPairSync, randomBytes, verify } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type RequestListener, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { bundleSchema, manifestSchema, type Bundle } from '@deshmia/shared/bundle';
import { canonicalBytes, sha256Hex } from '@deshmia/shared/canonical';
import { rfc7638Thumbprint, type EcPublicJwk } from '@deshmia/shared/jwk';
import { parseTsaResponse } from '@deshmia/shared/tsa';
import { bundleBuilder } from '../src/bundles/routes.ts';
import { decrypt, encrypt } from '../src/crypto/case-keys.ts';
import { openDb } from '../src/db/index.ts';
import { createSealer, type SealResult } from '../src/seal/index.ts';
import type { ManifestContent } from '../src/seal/manifest.ts';
import { loadSigningKey, type SigningKey } from '../src/seal/sign.ts';

const tmp = mkdtempSync(join(tmpdir(), 'deshmia-test-'));
const caDir = join(tmp, 'ca');
const tsaDir = join(caDir, 'localhost'); // the CA folder for http://localhost TSAs
const keyPath = join(tmp, 'signing.pem');
const masterKey = randomBytes(32);
const servers: Server[] = [];
let down = '';
let up = '';
let jwk: EcPublicJwk;

const openssl = (...args: string[]) =>
  execFileSync('openssl', args, { cwd: tsaDir, stdio: 'pipe' });

function listen(handler: RequestListener): Promise<string> {
  const server = createServer(handler);
  servers.push(server);
  return new Promise((resolve) =>
    server.listen(0, () => resolve(`http://localhost:${(server.address() as AddressInfo).port}/`)),
  );
}

const { protocol_no, prev_seal_hash, key_id, ...fixture } = manifestSchema.parse(
  JSON.parse(readFileSync(new URL('./fixtures/manifest.json', import.meta.url), 'utf8')),
);
const content = fixture as ManifestContent;

beforeAll(async () => {
  // Throwaway CA + TSA, so the real openssl verify path runs offline
  mkdirSync(tsaDir, { recursive: true });
  const ec = ['-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:P-256', '-nodes'];
  openssl(
    'req',
    '-x509',
    ...ec,
    '-keyout',
    'ca.key',
    '-out',
    'cacert.pem',
    '-subj',
    '/CN=Test CA',
    '-days',
    '1',
    '-addext',
    'basicConstraints=critical,CA:TRUE',
    '-addext',
    'keyUsage=critical,keyCertSign',
  );
  openssl('req', '-new', ...ec, '-keyout', 'tsa.key', '-out', 'tsa.csr', '-subj', '/CN=Test TSA');
  writeFileSync(join(tsaDir, 'ext.cnf'), 'extendedKeyUsage=critical,timeStamping\n');
  openssl(
    'x509',
    '-req',
    '-in',
    'tsa.csr',
    '-CA',
    'cacert.pem',
    '-CAkey',
    'ca.key',
    '-CAcreateserial',
    '-out',
    'tsa.crt',
    '-days',
    '1',
    '-extfile',
    'ext.cnf',
  );
  writeFileSync(join(tsaDir, 'serial'), '01\n');
  writeFileSync(
    join(tsaDir, 'tsa.cnf'),
    '[tsa]\ndefault_tsa = t\n[t]\nserial = serial\nsigner_digest = sha256\ndefault_policy = 1.2.3.4.1\n' +
      'digests = sha256\ness_cert_id_alg = sha256\ness_cert_id_chain = no\n',
  );

  down = await listen((_req, res) => res.writeHead(500).end());
  let n = 0;
  up = await listen(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk as Buffer);
    const [query, reply] = [`q${++n}.tsq`, `r${n}.tsr`];
    writeFileSync(join(tsaDir, query), Buffer.concat(chunks));
    openssl(
      'ts',
      '-reply',
      '-config',
      'tsa.cnf',
      '-queryfile',
      query,
      '-signer',
      'tsa.crt',
      '-inkey',
      'tsa.key',
      '-out',
      reply,
    );
    res.writeHead(200, { 'Content-Type': 'application/timestamp-reply' });
    res.end(readFileSync(join(tsaDir, reply)));
  });

  const pair = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  writeFileSync(keyPath, pair.privateKey.export({ type: 'pkcs8', format: 'pem' }));
  jwk = pair.publicKey.export({ format: 'jwk' }) as EcPublicJwk;
});

afterAll(() => {
  servers.forEach((s) => s.close());
  rmSync(tmp, { recursive: true, force: true });
});

// A fresh DB with one caseworker, one case and the test signing key
async function setup(urls: string[]) {
  const db = openDb(':memory:');
  const now = new Date().toISOString();
  db.prepare(
    'INSERT INTO signing_keys (key_id, public_jwk, thumbprint, created_at) VALUES (?, ?, ?, ?)',
  ).run('astra-2026-11', JSON.stringify(jwk), await rfc7638Thumbprint(jwk), now);
  db.prepare(
    'INSERT INTO caseworkers (id, username, password_hash, created_at) VALUES (?, ?, ?, ?)',
  ).run('cw', 'tester', 'x', now);
  db.prepare(
    'INSERT INTO cases (id, code, created_by, consent_at, safety_flags, recommended_mode, wrapped_key, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
  ).run(
    'case1',
    'PR-TEST',
    'cw',
    now,
    '{}',
    'mpc-tls',
    encrypt(masterKey, randomBytes(32), 'case1'),
    now,
  );
  const addCapture = db.prepare(
    "INSERT INTO captures (id, case_id, mode, target_url, status, created_at) VALUES (?, 'case1', 'mpc-tls', 'https://x.com/a/status/1', 'pending', ?)",
  );
  const signingKey: SigningKey = await loadSigningKey(db, keyPath);
  const seal = createSealer({ db, masterKey, signingKey, tsa: { urls, caDir } });
  const bundleFor = bundleBuilder(db, masterKey);
  return {
    db,
    newCapture() {
      const id = randomBytes(16).toString('hex');
      addCapture.run(id, now);
      return id;
    },
    seal,
    bundle(result: SealResult): Bundle {
      if (result.status !== 'sealed') throw new Error(`not sealed: ${result.status}`);
      return bundleSchema.parse(bundleFor(result.sealId)?.bundle);
    },
  };
}

it('wraps and unwraps case keys; wrong AAD or master key fails', () => {
  const caseKey = randomBytes(32);
  const wrapped = encrypt(masterKey, caseKey, 'case1');
  expect(decrypt(masterKey, wrapped, 'case1')).toEqual(caseKey);
  expect(() => decrypt(masterKey, wrapped, 'case2')).toThrow();
  expect(() => decrypt(randomBytes(32), wrapped, 'case1')).toThrow();
});

it('seals via the fallback TSA; hash, signature and timestamp verify; a changed byte breaks them', async () => {
  const t = await setup([down, up]);
  expect((await loadSigningKey(t.db, keyPath)).keyId).toBe('astra-2026-11');
  const foreign = join(tmp, 'foreign.pem');
  writeFileSync(
    foreign,
    generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey.export({
      type: 'pkcs8',
      format: 'pem',
    }),
  );
  await expect(loadSigningKey(t.db, foreign)).rejects.toThrow();
  await expect(loadSigningKey(t.db, join(tmp, 'missing.pem'))).rejects.toThrow();

  const result = await t.seal(t.newCapture(), content);
  const bundle = t.bundle(result);
  const bytes = canonicalBytes(bundle.manifest);
  const publicKey = createPublicKey({ key: bundle.public_key_jwk, format: 'jwk' });
  const signature = Buffer.from(bundle.signature.value_b64, 'base64');
  const check = (b: Uint8Array) =>
    verify('sha256', b, { key: publicKey, dsaEncoding: 'ieee-p1363' }, signature);

  expect(bundle.manifest).toMatchObject({
    ...content,
    prev_seal_hash: '0'.repeat(64),
    key_id: 'astra-2026-11',
  });
  expect(bundle.timestamp.tsa).toBe('localhost');
  expect(await sha256Hex(bytes)).toBe(bundle.manifest_sha256);
  expect(check(bytes)).toBe(true);
  expect(parseTsaResponse(Buffer.from(bundle.timestamp.response_b64, 'base64')).imprintHex).toBe(
    bundle.manifest_sha256,
  );

  const tampered = structuredClone(bundle.manifest);
  if (tampered.mode !== 'mpc-tls') throw new Error('fixture is mpc-tls');
  tampered.fields.full_text = tampered.fields.full_text.replace('where', 'wheRe'); // one byte
  const tamperedBytes = canonicalBytes(tampered);
  expect(await sha256Hex(tamperedBytes)).not.toBe(bundle.manifest_sha256);
  expect(check(tamperedBytes)).toBe(false);

  // Stored manifest is encrypted per case (SPEC §12.3)
  const stored = t.db.prepare('SELECT manifest_jcs FROM seals').get() as { manifest_jcs: string };
  expect(Buffer.from(stored.manifest_jcs, 'base64').toString('latin1')).not.toContain(
    'I know where',
  );
});

it('links every seal to the previous one and restarts numbering each month', async () => {
  const t = await setup([up]);
  // Concurrent seals still get distinct numbers and a linear chain (mutex)
  const [a, b] = (
    await Promise.all([
      t.seal(t.newCapture(), content, new Date('2026-11-30T23:59:58Z')),
      t.seal(t.newCapture(), content, new Date('2026-11-30T23:59:59Z')),
    ])
  ).map(t.bundle) as [Bundle, Bundle];
  const c = t.bundle(await t.seal(t.newCapture(), content, new Date('2026-12-01T00:00:00Z')));

  expect([a, b, c].map((x) => x.manifest.protocol_no)).toEqual([
    '2026/11/0001',
    '2026/11/0002',
    '2026/12/0001',
  ]);
  expect(a.manifest.prev_seal_hash).toBe('0'.repeat(64));
  expect(b.manifest.prev_seal_hash).toBe(a.manifest_sha256);
  expect(c.manifest.prev_seal_hash).toBe(b.manifest_sha256);
});

it('keeps the capture pending while both TSAs fail, and rejects after 10 attempts', async () => {
  const t = await setup([down]);
  const id = t.newCapture();
  for (let i = 1; i < 10; i++) expect((await t.seal(id, content)).status).toBe('pending');
  expect(await t.seal(id, content)).toEqual({
    status: 'rejected',
    rejectReason: 'TSA_UNAVAILABLE',
  });
  expect(
    t.db.prepare('SELECT status, reject_reason, tsa_attempts FROM captures WHERE id = ?').get(id),
  ).toEqual({
    status: 'rejected',
    reject_reason: 'TSA_UNAVAILABLE',
    tsa_attempts: 10,
  });
  expect(t.db.prepare('SELECT COUNT(*) AS n FROM seals').get()).toEqual({ n: 0 });
});
