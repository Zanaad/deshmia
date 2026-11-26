// Verifier webhook: secret check, token, policy, reject or seal (SPEC §5.1 step 7)
import { createHash, timingSafeEqual } from 'node:crypto';
import { Router } from 'express';
import { webhookPayload } from '@deshmia/shared/api-types';
import type { CaptureTokens } from '../captures/tokens.ts';
import { auditor, type Db } from '../db/index.ts';
import { AppError, parse } from '../errors.ts';
import { checkXPost } from '../policy/x-post.ts';

const digest = (s: string) => createHash('sha256').update(s).digest();

export function webhookRouter(
  db: Db,
  tokens: CaptureTokens,
  secret: string,
  xApiHost: string | undefined,
): Router {
  const audit = auditor(db);
  const reject = db.prepare(
    `UPDATE captures SET status = 'rejected', reject_reason = ?, server_name = ?,
       verifier_session_id = ?, received_at = ? WHERE id = ? AND status = 'pending'`,
  );
  const router = Router();

  router.post('/internal/webhook', (req, res) => {
    const given = req.get('X-Deshmia-Webhook-Secret') ?? '';
    if (!timingSafeEqual(digest(given), digest(secret))) throw new AppError('UNAUTHENTICATED');
    const payload = parse(webhookPayload, req.body);
    // Consumed whatever the policy result (SPEC §7)
    const captureId = tokens.consume(payload.session.captureToken);
    if (!captureId) throw new AppError('NOT_FOUND');

    const code = checkXPost(payload, xApiHost);
    reject.run(code, payload.server_name, payload.session.id, new Date().toISOString(), captureId);
    audit('verifier', 'capture.reject', captureId);
    res.json({ status: 'rejected' });
  });
  return router;
}
