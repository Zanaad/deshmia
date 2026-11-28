// Seal detail, .deshmia bundle and PDF certificate downloads (SPEC §8)
import { Router, type RequestHandler } from 'express';
import {
  certificateQuery,
  type RecommendedMode,
  type SealResponse,
} from '@deshmia/shared/api-types';
import type { Bundle } from '@deshmia/shared/bundle';
import { decrypt } from '../crypto/case-keys.ts';
import { auditor, type Db } from '../db/index.ts';
import { AppError, parse } from '../errors.ts';
import { certificatePdf } from '../pdf/certificate.ts';

interface SealRow {
  manifest_jcs: string;
  manifest_sha256: string;
  signature_b64: string;
  tsa_name: string;
  tsa_response_b64: string;
  tsa_gen_time: string;
  public_jwk: string;
  case_id: string;
  case_code: string;
  recommended_mode: RecommendedMode;
  wrapped_key: Buffer;
}

// Assembles the SPEC §13.1 bundle for one seal, plus its case code
export function bundleBuilder(db: Db, masterKey: Buffer) {
  const select = db.prepare(
    `SELECT s.manifest_jcs, s.manifest_sha256, s.signature_b64, s.tsa_name, s.tsa_response_b64,
       s.tsa_gen_time, k.public_jwk, c.id AS case_id, c.code AS case_code, c.recommended_mode, c.wrapped_key
     FROM seals s
     JOIN signing_keys k ON k.key_id = s.key_id
     JOIN captures p ON p.id = s.capture_id
     JOIN cases c ON c.id = p.case_id
     WHERE s.id = ?`,
  );
  return (
    sealId: string,
  ): { bundle: Bundle; caseCode: string; recommendedMode: RecommendedMode } | undefined => {
    const row = select.get(sealId) as SealRow | undefined;
    if (!row) return undefined;
    const caseKey = decrypt(masterKey, row.wrapped_key, row.case_id);
    const jcs = decrypt(caseKey, Buffer.from(row.manifest_jcs, 'base64'), sealId);
    const bundle: Bundle = {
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
    return { bundle, caseCode: row.case_code, recommendedMode: row.recommended_mode };
  };
}

export function bundlesRouter(
  db: Db,
  masterKey: Buffer,
  requireSession: RequestHandler,
  verifyOrigin: string,
): Router {
  const sealFor = bundleBuilder(db, masterKey);
  const audit = auditor(db);
  const find = (id: unknown) => {
    const found = sealFor(String(id));
    if (!found) throw new AppError('NOT_FOUND');
    return found;
  };
  const router = Router();

  router.get('/seals/:id', requireSession, (req, res) => {
    const { bundle, caseCode, recommendedMode } = find(req.params.id);
    const { manifest } = bundle;
    res.json({
      id: String(req.params.id),
      protocolNo: manifest.protocol_no,
      caseCode,
      recommendedMode,
      mode: manifest.mode,
      manifest,
      manifestSha256: bundle.manifest_sha256,
      tsaGenTime: bundle.timestamp.gen_time,
      keyId: manifest.key_id,
    } satisfies SealResponse);
  });

  router.get('/seals/:id/bundle', requireSession, (req, res) => {
    const { bundle } = find(req.params.id);
    audit(req.caseworkerId!, 'bundle.download', String(req.params.id));
    res
      .attachment(`${bundle.manifest.protocol_no.replaceAll('/', '-')}.deshmia`)
      .type('application/json')
      .send(JSON.stringify(bundle));
  });

  router.get('/seals/:id/certificate.pdf', requireSession, async (req, res) => {
    const { lang } = parse(certificateQuery, req.query);
    const { bundle, caseCode, recommendedMode } = find(req.params.id);
    const pdf = await certificatePdf({ bundle, caseCode, recommendedMode, lang, verifyOrigin });
    audit(req.caseworkerId!, 'certificate.download', String(req.params.id));
    res
      .attachment(`${bundle.manifest.protocol_no.replaceAll('/', '-')}.pdf`)
      .type('application/pdf')
      .send(Buffer.from(pdf));
  });
  return router;
}
