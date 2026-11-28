// Verifier webhook: secret check, token, policy, then reject or seal (SPEC §5.1 step 7)
import { createHash, timingSafeEqual } from 'node:crypto';
import { Router } from 'express';
import { webhookPayload } from '@deshmia/shared/api-types';
import type { CaptureTokens } from '../captures/tokens.ts';
import { decrypt, encrypt } from '../crypto/case-keys.ts';
import { auditor, type Db } from '../db/index.ts';
import { AppError, parse } from '../errors.ts';
import { checkXPost } from '../policy/x-post.ts';
import type { Sealer } from '../seal/index.ts';
import type { ManifestContent } from '../seal/manifest.ts';

const digest = (s: string) => createHash('sha256').update(s).digest();

export interface WebhookDeps {
  db: Db;
  masterKey: Buffer;
  tokens: CaptureTokens;
  seal: Sealer;
  secret: string;
  xApiHost: string | undefined;
}

export function webhook({ db, masterKey, tokens, seal, secret, xApiHost }: WebhookDeps) {
  const audit = auditor(db);
  const captureOf = db.prepare(
    `SELECT p.target_url, c.id AS case_id, c.wrapped_key FROM captures p
     JOIN cases c ON c.id = p.case_id WHERE p.id = ? AND p.status = 'pending'`,
  );
  const receive = db.prepare(
    `UPDATE captures SET server_name = ?, verifier_session_id = ?, received_at = ?,
       revealed_enc = ? WHERE id = ?`,
  );
  const reject = db.prepare(
    "UPDATE captures SET status = 'rejected', reject_reason = ? WHERE id = ?",
  );
  // Sealing is waiting on the TSA (SPEC §12.5)
  const waiting = db.prepare(
    `SELECT p.id, p.revealed_enc, c.id AS case_id, c.wrapped_key FROM captures p
     JOIN cases c ON c.id = p.case_id
     WHERE p.status = 'pending' AND p.tsa_attempts > 0 AND p.revealed_enc IS NOT NULL`,
  );
  const caseKey = (row: { case_id: string; wrapped_key: Buffer }) =>
    decrypt(masterKey, row.wrapped_key, row.case_id);

  async function sealAndAudit(captureId: string, content: ManifestContent) {
    const result = await seal(captureId, content);
    if (result.status !== 'pending') audit('verifier', `capture.${result.status}`, captureId);
  }

  const router = Router();
  router.post('/internal/webhook', async (req, res) => {
    const given = req.get('X-Deshmia-Webhook-Secret') ?? '';
    if (!timingSafeEqual(digest(given), digest(secret))) throw new AppError('UNAUTHENTICATED');
    const payload = parse(webhookPayload, req.body);
    // Consumed whatever the policy result (SPEC §7)
    const captureId = tokens.consume(payload.session.captureToken);
    if (!captureId) throw new AppError('NOT_FOUND');
    const capture = captureOf.get(captureId) as
      { target_url: string; case_id: string; wrapped_key: Buffer } | undefined;
    if (!capture) throw new AppError('NOT_FOUND'); // expired or abandoned meanwhile

    const result = checkXPost(payload, xApiHost, capture.target_url);
    // Revealed content is stored only encrypted with the case key (SPEC §12.3)
    const enc =
      'content' in result
        ? encrypt(caseKey(capture), Buffer.from(JSON.stringify(result.content)), captureId)
        : null;
    receive.run(payload.server_name, payload.session.id, new Date().toISOString(), enc, captureId);
    if ('code' in result) {
      reject.run(result.code, captureId);
      audit('verifier', 'capture.rejected', captureId);
    } else {
      await sealAndAudit(captureId, result.content);
    }
    res.json({ ok: true });
  });

  // Runs in the 1-minute sweep: retries seals the TSA failed, never two runs at once
  let retrying = false;
  async function retry() {
    if (retrying) return;
    retrying = true;
    try {
      const rows = waiting.all() as {
        id: string;
        revealed_enc: Buffer;
        case_id: string;
        wrapped_key: Buffer;
      }[];
      for (const row of rows) {
        try {
          const content = JSON.parse(decrypt(caseKey(row), row.revealed_enc, row.id).toString());
          await sealAndAudit(row.id, content as ManifestContent);
        } catch {
          // This row stays pending; the rest are still sealed. Nothing is logged: content never is
        }
      }
    } finally {
      retrying = false;
    }
  }
  return { router, retry };
}
