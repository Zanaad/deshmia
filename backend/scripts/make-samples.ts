// Writes the demo bundles, the intake sample's file and the one-time demo key to frontend/public (SPEC §22 M8)
import { generateKeyPairSync, randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { keysJsonSchema, manifestSchema, type Bundle } from '@deshmia/shared/bundle';
import { canonicalBytes, sha256Hex } from '@deshmia/shared/canonical';
import { rfc7638Thumbprint, type EcPublicJwk } from '@deshmia/shared/jwk';
import { bundleBuilder } from '../src/bundles/routes.ts';
import { encrypt } from '../src/crypto/case-keys.ts';
import { openDb } from '../src/db/index.ts';
import { createSealer } from '../src/seal/index.ts';
import type { ManifestContent } from '../src/seal/manifest.ts';
import { signP1363 } from '../src/seal/sign.ts';

const root = new URL('../../', import.meta.url);
const at = (path: string) => new URL(path, root);
const now = new Date().toISOString();

// In memory: samples never take a real protocol number or enter ASTRA's chain
const db = openDb(':memory:');
const masterKey = randomBytes(32);
// Private keys live only in this process, so nothing else can ever pass step 3 with the demo key
const demo = generateKeyPairSync('ec', { namedCurve: 'P-256' });
const keyId = `demo-${now.slice(0, 7)}`;
const jwk = demo.publicKey.export({ format: 'jwk' }) as EcPublicJwk;
const thumbprint = await rfc7638Thumbprint(jwk);

db.prepare(
  'INSERT INTO signing_keys (key_id, public_jwk, thumbprint, created_at) VALUES (?, ?, ?, ?)',
).run(keyId, JSON.stringify(jwk), thumbprint, now);
db.prepare(
  'INSERT INTO caseworkers (id, username, password_hash, created_at) VALUES (?, ?, ?, ?)',
).run('samples', 'samples', 'x', now);
db.prepare(
  'INSERT INTO cases (id, code, created_by, consent_at, safety_flags, recommended_mode, wrapped_key, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
).run(
  'case',
  'PR-DEMO',
  'samples',
  now,
  '{}',
  'mpc-tls',
  encrypt(masterKey, randomBytes(32), 'case'),
  now,
);
db.prepare(
  "INSERT INTO captures (id, case_id, mode, target_url, status, created_at) VALUES ('capture', 'case', 'mpc-tls', 'https://x.com/deshmia_fixture/status/1861234567890123456', 'pending', ?)",
).run(now);

const { protocol_no, prev_seal_hash, key_id, ...content } = manifestSchema.parse(
  JSON.parse(readFileSync(at('backend/test/fixtures/manifest.json'), 'utf8')),
);
const seal = createSealer({
  db,
  masterKey,
  signingKey: { keyId, privateKey: demo.privateKey },
  tsa: {
    urls: [
      process.env.TSA_PRIMARY_URL ?? 'https://freetsa.org/tsr',
      process.env.TSA_FALLBACK_URL ?? 'http://timestamp.digicert.com',
    ],
    caDir: fileURLToPath(at('infra/tsa')),
  },
});
const result = await seal('capture', content as ManifestContent);
if (result.status !== 'sealed') throw new Error('no timestamp authority answered; nothing written');
const intact = bundleBuilder(db, masterKey)(result.sealId)!.bundle;

// Intake: only the file's hash is sealed; the file ships next to it for the File check
const intakeFile = new TextEncoder().encode(
  'Demo chat export for the Dëshmia verifier.\nChange one character and the File check fails.\n',
) as Uint8Array<ArrayBuffer>;
const fileSha256 = await sha256Hex(intakeFile);
db.prepare(
  "INSERT INTO captures (id, case_id, mode, target_url, status, created_at) VALUES ('intake', 'case', 'intake', ?, 'pending', ?)",
).run(`urn:sha256:${fileSha256}`, now);
const intakeResult = await seal('intake', {
  mode: 'intake',
  fields: {
    file_sha256: fileSha256,
    size_bytes: intakeFile.length,
    media_type: 'text/plain',
    platform: 'whatsapp',
  },
  not_revealed: [],
  captured_at: now,
});
if (intakeResult.status !== 'sealed') {
  throw new Error('no timestamp authority answered; nothing written');
}
const intake = bundleBuilder(db, masterKey)(intakeResult.sealId)!.bundle;

const edited: Bundle = structuredClone(intact);
if (edited.manifest.mode !== 'mpc-tls') throw new Error('the fixture is an mpc-tls manifest');
edited.manifest.fields.full_text = edited.manifest.fields.full_text.replace(
  'I know where you work',
  'I know you work hard',
);

// Self-consistent signature from a key ASTRA never published: fails step 3 only
const stranger = generateKeyPairSync('ec', { namedCurve: 'P-256' });
const foreign: Bundle = {
  ...intact,
  signature: {
    ...intact.signature,
    value_b64: signP1363(stranger.privateKey, canonicalBytes(intact.manifest)),
  },
  public_key_jwk: stranger.publicKey.export({ format: 'jwk' }) as EcPublicJwk,
};

mkdirSync(at('frontend/public/samples/'), { recursive: true });
for (const [name, bundle] of [
  ['intact', intact],
  ['edited', edited],
  ['foreign-key', foreign],
  ['intake', intake],
] as const) {
  writeFileSync(
    at(`frontend/public/samples/${name}.deshmia`),
    JSON.stringify(bundle, null, 2) + '\n',
  );
}
writeFileSync(at('frontend/public/samples/intake.txt'), intakeFile);

// The window is TSA time ± 1 minute around both seals: it validates the samples and nothing later
const times = [intact, intake].map((b) => Date.parse(b.timestamp.gen_time));
const [first, last] = [Math.min(...times), Math.max(...times)];
const keysPath = at('frontend/public/keys.json');
const keys = keysJsonSchema.parse(JSON.parse(readFileSync(keysPath, 'utf8')));
keys.keys = [
  ...keys.keys.filter((k) => !k.key_id.startsWith('demo-')),
  {
    key_id: keyId,
    thumbprint,
    jwk,
    valid_from: new Date(first - 60_000).toISOString(),
    valid_to: new Date(last + 60_000).toISOString(),
  },
];
writeFileSync(keysPath, JSON.stringify(keys, null, 2) + '\n');
console.log(
  `samples written: ${intact.manifest.protocol_no}, ${intact.timestamp.tsa} ${intact.timestamp.gen_time}, ${keyId}`,
);
