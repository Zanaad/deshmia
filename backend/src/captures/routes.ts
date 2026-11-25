// Capture creation (mpc-tls token; witness in M5), polling, abandon (SPEC §5, §8)
import { randomBytes } from 'node:crypto';
import { Router, type RequestHandler } from 'express';
import {
  abandonRequest,
  createCaptureRequest,
  X_POST_URL,
  type CaptureStatusResponse,
  type CreateMpcTlsCaptureResponse,
} from '@deshmia/shared/api-types';
import { auditor, type Db } from '../db/index.ts';
import { AppError, limit, parse } from '../errors.ts';
import type { CaptureStatusOps } from './status.ts';
import type { CaptureTokens } from './tokens.ts';

export interface CaptureRouteDeps {
  db: Db;
  requireSession: RequestHandler;
  tokens: CaptureTokens;
  status: CaptureStatusOps;
  notaryOrigin: string;
  xApiHost: string | undefined;
}

export function capturesRouter(deps: CaptureRouteDeps): Router {
  const { db, requireSession, tokens, status, notaryOrigin, xApiHost } = deps;
  const caseExists = db.prepare('SELECT 1 FROM cases WHERE id = ?');
  const insert = db.prepare(
    `INSERT INTO captures (id, case_id, mode, target_url, status, created_at)
     VALUES (?, ?, 'mpc-tls', ?, 'pending', ?)`,
  );
  const poll = db.prepare(
    `SELECT p.status, p.reject_reason AS rejectReason, s.id AS sealId
     FROM captures p LEFT JOIN seals s ON s.capture_id = p.id WHERE p.id = ?`,
  );
  const abandon = db.prepare(
    "UPDATE captures SET status = 'abandoned' WHERE id = ? AND status = 'pending'",
  );
  const audit = auditor(db);
  const create = db.transaction((captureId: string, caseId: string, targetUrl: string) => {
    insert.run(captureId, caseId, targetUrl, new Date().toISOString());
    return tokens.issue(captureId);
  });
  // The extension turns https: into wss and anything else into ws (SPEC §2)
  const wsOrigin = notaryOrigin.replace(/^http/, 'ws');
  const router = Router();

  router.post('/cases/:id/captures', requireSession, limit(3600_000, 20, true), (req, res) => {
    const { mode, targetUrl } = parse(createCaptureRequest, req.body);
    // Witness mode arrives in M5; mpc-tls needs X_API_HOST from M4 (no open relay without it)
    if (mode === 'witness' || !xApiHost) return void res.sendStatus(501);
    if (!X_POST_URL.test(targetUrl)) throw new AppError('TARGET_URL_INVALID');
    const caseId = String(req.params.id);
    if (!caseExists.get(caseId)) throw new AppError('NOT_FOUND');
    const captureId = randomBytes(16).toString('hex');
    const { token, expiresAt } = create(captureId, caseId, targetUrl);
    audit(req.caseworkerId!, 'capture.create', captureId);
    // Both URLs must match the plugin's config.requests[] exactly (SPEC §6.2)
    res.json({
      captureId,
      token,
      verifierUrl: `${notaryOrigin}/t/${token}`,
      proxyUrl: `${wsOrigin}/t/${token}/proxy?token=${xApiHost}`,
      expiresAt,
    } satisfies CreateMpcTlsCaptureResponse);
  });

  router.get('/captures/:id', requireSession, (req, res) => {
    const id = String(req.params.id);
    status.expire(id);
    const row = poll.get(id) as CaptureStatusResponse | undefined;
    if (!row) throw new AppError('NOT_FOUND');
    res.json(row);
  });

  // The reason is validated but not stored: plugin errors may quote page content (invariant 4)
  router.post('/captures/:id/abandon', requireSession, (req, res) => {
    parse(abandonRequest, req.body);
    const id = String(req.params.id);
    if (!poll.get(id)) throw new AppError('NOT_FOUND');
    if (abandon.run(id).changes) {
      tokens.consumeForCapture(id); // an abandoned capture's token never opens the verifier again
      audit(req.caseworkerId!, 'capture.abandon', id);
    }
    res.sendStatus(204);
  });

  return router;
}
