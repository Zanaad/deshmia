// Seal detail, .deshmia bundle and PDF certificate downloads (SPEC §8)
import { Router } from 'express';
import type { Bundle } from '@deshmia/shared/bundle';
import { requireSession } from '../auth/sessions.ts';
import { decrypt } from '../crypto/case-keys.ts';
import type { Db } from '../db/index.ts';
import { notImplemented } from '../errors.ts';

interface SealRow {
  manifest_jcs: string;
  manifest_sha256: string;
  signature_b64: string;
  tsa_name: string;
  tsa_response_b64: string;
  tsa_gen_time: string;
  public_jwk: string;
  case_id: string;
  wrapped_key: Buffer;
}

// Assembles the SPEC §13.1 bundle for one seal
export function bundleBuilder(db: Db, masterKey: Buffer) {
  const select = db.prepare(
    `SELECT s.manifest_jcs, s.manifest_sha256, s.signature_b64, s.tsa_name, s.tsa_response_b64,
       s.tsa_gen_time, k.public_jwk, c.id AS case_id, c.wrapped_key
     FROM seals s
     JOIN signing_keys k ON k.key_id = s.key_id
     JOIN captures p ON p.id = s.capture_id
     JOIN cases c ON c.id = p.case_id
     WHERE s.id = ?`,
  );
  return (sealId: string): Bundle | undefined => {
    const row = select.get(sealId) as SealRow | undefined;
    if (!row) return undefined;
    const caseKey = decrypt(masterKey, row.wrapped_key, row.case_id);
    const jcs = decrypt(caseKey, Buffer.from(row.manifest_jcs, 'base64'), sealId);
    return {
      format: 'deshmia/1',
      manifest: JSON.parse(jcs.toString('utf8')),
      manifest_sha256: row.manifest_sha256,
      signature: { alg: 'ES256', encoding: 'ieee-p1363', value_b64: row.signature_b64 },
      timestamp: {
        tsa: row.tsa_name,
        response_b64: row.tsa_response_b64,
        gen_time: row.tsa_gen_time,
      },
      public_key_jwk: JSON.parse(row.public_jwk),
    };
  };
}

export function bundlesRouter(db: Db, masterKey: Buffer): Router {
  const bundleFor = bundleBuilder(db, masterKey);
  const router = Router();
  router.get('/seals/:id', notImplemented);
  router.get('/seals/:id/bundle', requireSession, (req, res) => {
    const bundle = bundleFor(String(req.params.id));
    // The SPEC §9 envelope arrives with errors.ts in M3
    if (!bundle) return void res.sendStatus(404);
    res
      .attachment(`${bundle.manifest.protocol_no.replaceAll('/', '-')}.deshmia`)
      .type('application/json')
      .send(JSON.stringify(bundle));
  });
  router.get('/seals/:id/certificate.pdf', notImplemented);
  return router;
}
