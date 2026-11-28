// Capture creation (mpc-tls token; witness and intake sealed in the request), polling, abandon (SPEC §5, §8)
import { randomBytes } from 'node:crypto';
import { Router, type RequestHandler } from 'express';
import {
  abandonRequest,
  createCaptureRequest,
  X_POST_URL,
  type CaptureStatusResponse,
  type CreateMpcTlsCaptureResponse,
  type CreateSealedCaptureResponse,
  type ErrorCode,
} from '@deshmia/shared/api-types';
import { TELEGRAM_POST_URL } from '@deshmia/shared/telegram-post';
import { decrypt, encrypt } from '../crypto/case-keys.ts';
import { auditor, type Db } from '../db/index.ts';
import { AppError, limit, parse } from '../errors.ts';
import { checkWitness } from '../policy/witness.ts';
import type { Sealer } from '../seal/index.ts';
import type { ManifestContent } from '../seal/manifest.ts';
import type { CaptureStatusOps } from './status.ts';
import type { FetchWitness } from '../witness/fetch.ts';
import type { CaptureTokens } from './tokens.ts';

export interface CaptureRouteDeps {
  db: Db;
  masterKey: Buffer;
  seal: Sealer;
  requireSession: RequestHandler;
  tokens: CaptureTokens;
  status: CaptureStatusOps;
  notaryOrigin: string;
  xApiHost: string | undefined;
  fetchWitness: FetchWitness;
}

// Witness, intake and her uploads: stored, judged and sealed in the request (SPEC §5.2, §5.4, §5.6)
export function receiver(db: Db, masterKey: Buffer, seal: Sealer) {
  // Content is stored encrypted (SPEC §12.3) so the sweep can retry the TSA (§12.5)
  const insertReceived = db.prepare(
    `INSERT INTO captures (id, case_id, mode, target_url, status, reject_reason, revealed_enc,
       created_at, received_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  const audit = auditor(db);
  return async function sealReceived(
    actor: string,
    caseId: string,
    wrappedKey: Buffer,
    mode: 'witness' | 'intake',
    targetUrl: string,
    result: { code: ErrorCode } | { content: ManifestContent },
  ): Promise<CreateSealedCaptureResponse> {
    const captureId = randomBytes(16).toString('hex');
    const content = 'content' in result ? result.content : undefined;
    const now = content?.captured_at ?? new Date().toISOString();
    const enc = content
      ? encrypt(
          decrypt(masterKey, wrappedKey, caseId),
          Buffer.from(JSON.stringify(content)),
          captureId,
        )
      : null;
    const code = 'code' in result ? result.code : null;
    insertReceived.run(
      captureId,
      caseId,
      mode,
      targetUrl,
      code ? 'rejected' : 'pending',
      code,
      enc,
      now,
      now,
    );
    audit(actor, 'capture.create', captureId);
    if (!content) {
      audit(actor, 'capture.rejected', captureId);
      return { captureId, status: 'rejected', rejectReason: code, sealId: null };
    }
    const sealed = await seal(captureId, content);
    return {
      captureId,
      status: sealed.status,
      rejectReason: sealed.status === 'rejected' ? sealed.rejectReason : null,
      sealId: sealed.status === 'sealed' ? sealed.sealId : null,
    };
  };
}

export function capturesRouter(deps: CaptureRouteDeps): Router {
  const { db, masterKey, seal, requireSession, tokens, status, notaryOrigin, xApiHost } = deps;
  const { fetchWitness } = deps;
  const caseExists = db.prepare('SELECT 1 FROM cases WHERE id = ?');
  const caseKey = db.prepare('SELECT wrapped_key FROM cases WHERE id = ?');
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
  // SPEC §18: witness and intake have their own hourly budgets
  const limits: Record<string, RequestHandler> = {
    'mpc-tls': limit(3600_000, 20, true),
    witness: limit(3600_000, 10, true),
    intake: limit(3600_000, 30, true),
  };
  const limitByMode: RequestHandler = (req, res, next) => {
    const mode = (req.body as { mode?: unknown } | undefined)?.mode;
    return (limits[String(mode)] ?? limits['mpc-tls']!)(req, res, next);
  };

  const sealReceived = receiver(db, masterKey, seal);
  const router = Router();

  router.post('/cases/:id/captures', requireSession, limitByMode, async (req, res) => {
    const body = parse(createCaptureRequest, req.body);
    const caseId = String(req.params.id);

    if (body.mode === 'intake') {
      const owner = caseKey.get(caseId) as { wrapped_key: Buffer } | undefined;
      if (!owner) throw new AppError('NOT_FOUND');
      // Only the hash and these facts exist server-side (CLAUDE.md invariant 14)
      const content: ManifestContent = {
        mode: 'intake',
        fields: {
          file_sha256: body.fileSha256,
          size_bytes: body.sizeBytes,
          media_type: body.mediaType,
          platform: body.platform,
        },
        not_revealed: [],
        captured_at: new Date().toISOString(),
      };
      const target = `urn:sha256:${body.fileSha256}`;
      return void res.json(
        await sealReceived(req.caseworkerId!, caseId, owner.wrapped_key, 'intake', target, {
          content,
        }),
      );
    }

    const { mode, targetUrl } = body;
    if (mode === 'witness') {
      if (!TELEGRAM_POST_URL.test(targetUrl)) throw new AppError('TARGET_URL_INVALID');
      const owner = caseKey.get(caseId) as { wrapped_key: Buffer } | undefined;
      if (!owner) throw new AppError('NOT_FOUND');
      // A failed fetch stores nothing and answers with its error (SPEC §9)
      const page = await fetchWitness(targetUrl);
      const result = checkWitness(targetUrl, page);
      return void res.json(
        await sealReceived(
          req.caseworkerId!,
          caseId,
          owner.wrapped_key,
          'witness',
          targetUrl,
          result,
        ),
      );
    }
    // mpc-tls needs X_API_HOST (no open relay without it)
    if (!xApiHost) return void res.sendStatus(501);
    if (!X_POST_URL.test(targetUrl)) throw new AppError('TARGET_URL_INVALID');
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
