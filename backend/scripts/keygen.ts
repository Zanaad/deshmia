// Creates the ECDSA signing key, registers it and prints keys.json (SPEC §12.2, §13.2)
import { generateKeyPairSync } from 'node:crypto';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { rfc7638Thumbprint, type EcPublicJwk } from '@deshmia/shared/jwk';
import { config } from '../src/config.ts';
import { openDb } from '../src/db/index.ts';
import { keysQuery } from '../src/keys/routes.ts';

const path = config.SIGNING_KEY_PATH;
const now = new Date().toISOString();
const keyId = `astra-${now.slice(0, 7)}`;
const db = openDb(config.DB_PATH);

if (existsSync(path)) throw new Error(`${path} already exists`);
if (db.prepare('SELECT 1 FROM signing_keys WHERE key_id = ?').get(keyId)) {
  throw new Error(`${keyId} already exists`);
}

const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
const jwk = publicKey.export({ format: 'jwk' }) as EcPublicJwk;
mkdirSync(dirname(path), { recursive: true });
writeFileSync(path, privateKey.export({ type: 'pkcs8', format: 'pem' }), {
  mode: 0o400,
  flag: 'wx',
});
db.prepare(
  'INSERT INTO signing_keys (key_id, public_jwk, thumbprint, created_at) VALUES (?, ?, ?, ?)',
).run(keyId, JSON.stringify(jwk), await rfc7638Thumbprint(jwk), now);

// Every key, so the printed file can replace frontend/public/keys.json
console.log(JSON.stringify(keysQuery(db)(), null, 2));
