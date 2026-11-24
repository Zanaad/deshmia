// Signing key loading and ECDSA P-256 over canonical bytes, P1363 (SPEC §12.2, §12.5 step 3)
import { createPrivateKey, createPublicKey, sign, type KeyObject } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { rfc7638Thumbprint, type EcPublicJwk } from '@deshmia/shared/jwk';
import type { Db } from '../db/index.ts';

export interface SigningKey {
  keyId: string;
  privateKey: KeyObject;
}

// Throws if the file is missing or matches no active signing_keys row (SPEC §12.2)
export async function loadSigningKey(db: Db, path: string): Promise<SigningKey> {
  const privateKey = createPrivateKey(readFileSync(path));
  const jwk = createPublicKey(privateKey).export({ format: 'jwk' }) as EcPublicJwk;
  const row = db
    .prepare('SELECT key_id FROM signing_keys WHERE thumbprint = ? AND retired_at IS NULL')
    .get(await rfc7638Thumbprint(jwk)) as { key_id: string } | undefined;
  if (!row) throw new Error('signing key matches no active row in signing_keys');
  return { keyId: row.key_id, privateKey };
}

export function signP1363(key: KeyObject, bytes: Uint8Array): string {
  return sign('sha256', bytes, { key, dsaEncoding: 'ieee-p1363' }).toString('base64');
}
