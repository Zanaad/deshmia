// Her access (SPEC §5.5, §5.6): the caseworker's code controls, her sign-in, her records, what she
// sends, her danger alert. No account
import { createHash, randomBytes, randomInt } from 'node:crypto';
import { hash, verify } from 'argon2';
import express, { Router, type Request, type RequestHandler, type Response } from 'express';
import {
  alertLocation,
  certificateQuery,
  clientDownloadsRequest,
  clientLinkRequest,
  clientLoginRequest,
  emergencyNumber,
  guessPlatform,
  uploadActionRequest,
  type AlertLocation,
  type AlertsResponse,
  type ClientCaseResponse,
  type ClientRecordResponse,
  type Country,
  type CreateAlertResponse,
  type CreateClientCodeResponse,
  type SealLinkResponse,
} from '@deshmia/shared/api-types';
import { INTAKE_MEDIA_TYPES, PLATFORMS } from '@deshmia/shared/bundle';
import { bundleBuilder } from '../bundles/routes.ts';
import { sha256Hex } from '../auth/sessions.ts';
import { receiver } from '../captures/routes.ts';
import { CODE_CHARS } from '../cases/routes.ts';
import { decrypt, encrypt } from '../crypto/case-keys.ts';
import { auditor, type Db } from '../db/index.ts';
import { AppError, limit, parse } from '../errors.ts';
import { certificatePdf } from '../pdf/certificate.ts';
import type { Sealer } from '../seal/index.ts';
import type { ManifestContent } from '../seal/manifest.ts';

declare global {
  namespace Express {
    interface Request {
      clientCaseId?: string;
    }
  }
}

const COOKIE = 'deshmia_cid';
const IDLE_MS = 15 * 60_000;
const MAX_MS = 2 * 3600_000;
const MAX_FAILED = 5;
const UPLOAD_MAX_BYTES = 20 * 1024 * 1024; // SPEC §5.6
const ALERT_KEEP_MS = 7 * 24 * 3600_000; // her location is deleted after 7 days
const ALERT_LOCATION_MS = 10 * 60_000; // her location may follow the alert for 10 minutes
const group = () =>
  Array.from({ length: 4 }, () => CODE_CHARS[randomInt(CODE_CHARS.length)]).join('');
// PR-7Q4K-H3XM-92PD: the case code, then the secret; spaces and case don't matter when typed
const CODE = new RegExp(`^(PR-[${CODE_CHARS}]{4})-([${CODE_CHARS}]{4}-[${CODE_CHARS}]{4})$`);

export interface ClientDeps {
  db: Db;
  masterKey: Buffer;
  seal: Sealer;
  requireSession: RequestHandler;
  verifyOrigin: string;
  secure: boolean;
}

export function clientAccess(deps: ClientDeps) {
  const { db, masterKey, seal, requireSession, verifyOrigin, secure } = deps;
  const audit = auditor(db);
  const sealFor = bundleBuilder(db, masterKey);
  const sealReceived = receiver(db, masterKey, seal);
  const caseKeyOf = db.prepare('SELECT wrapped_key, country FROM cases WHERE id = ?');
  const keyOf = (caseId: string) => {
    const { wrapped_key } = caseKeyOf.get(caseId) as { wrapped_key: Buffer };
    return decrypt(masterKey, wrapped_key, caseId);
  };
  const insertUpload = db.prepare(
    `INSERT INTO client_uploads (id, case_id, kind, body_enc, media_type, size_bytes, platform,
       capture_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  const fileOf = db.prepare(
    "SELECT body_enc, media_type FROM client_uploads WHERE id = ? AND case_id = ? AND kind = 'file'",
  );
  const markOpened = db.prepare(
    'UPDATE client_uploads SET opened_at = COALESCE(opened_at, ?) WHERE id = ? AND case_id = ?',
  );
  const markDone = db.prepare(
    `UPDATE client_uploads SET done_at = ?, opened_at = COALESCE(opened_at, ?)
     WHERE id = ? AND case_id = ?`,
  );
  const deleteUpload = db.prepare('DELETE FROM client_uploads WHERE id = ? AND case_id = ?');
  const markChecked = db.prepare(
    `UPDATE client_uploads SET checked_at = ?, opened_at = COALESCE(opened_at, ?)
     WHERE id = ? AND case_id = ?`,
  );
  const setSource = db.prepare('UPDATE client_uploads SET source = ? WHERE id = ? AND case_id = ?');
  const linkOf = db.prepare(
    `SELECT body_enc, capture_id, source FROM client_uploads
     WHERE id = ? AND case_id = ? AND kind = 'link'`,
  );
  const setCapture = db.prepare(
    'UPDATE client_uploads SET capture_id = ? WHERE id = ? AND case_id = ?',
  );
  const insertAlert = db.prepare(
    'INSERT INTO danger_alerts (id, case_id, location_enc, created_at) VALUES (?, ?, ?, ?)',
  );
  const locateAlert = db.prepare(
    'UPDATE danger_alerts SET location_enc = ? WHERE id = ? AND case_id = ? AND created_at > ?',
  );
  const recentAlerts = db.prepare(
    `SELECT a.id, a.case_id, a.location_enc, a.created_at, a.seen_at, c.code, c.wrapped_key
     FROM danger_alerts a JOIN cases c ON c.id = a.case_id ORDER BY a.created_at DESC`,
  );
  const seeAlert = db.prepare(
    'UPDATE danger_alerts SET seen_at = ?, seen_by = ? WHERE id = ? AND seen_at IS NULL',
  );
  const dropAlerts = db.prepare('DELETE FROM danger_alerts WHERE created_at <= ?');
  const locationEnc = (caseId: string, id: string, location: AlertLocation) =>
    encrypt(keyOf(caseId), Buffer.from(JSON.stringify(location)), id);
  // One budget for files and links together (SPEC §5.6)
  const uploadLimit = limit(24 * 3600_000, 10, 'case');
  const alertLimit = limit(60_000, 5, 'case');
  const caseCodeOf = db.prepare('SELECT code FROM cases WHERE id = ?');
  const upsertCode = db.prepare(
    `INSERT INTO client_codes (case_id, code_hash, created_by, created_at) VALUES (?, ?, ?, ?)
     ON CONFLICT (case_id) DO UPDATE SET code_hash = excluded.code_hash, failed = 0,
       locked_at = NULL, created_by = excluded.created_by, created_at = excluded.created_at`,
  );
  const deleteCode = db.prepare('DELETE FROM client_codes WHERE case_id = ?');
  const endCaseSessions = db.prepare('DELETE FROM client_sessions WHERE case_id = ?');
  const setDownloads = db.prepare('UPDATE cases SET client_downloads = ? WHERE id = ?');
  const codeOf = db.prepare(
    `SELECT c.id AS case_id, k.code_hash, k.locked_at FROM cases c
     JOIN client_codes k ON k.case_id = c.id WHERE c.code = ?`,
  );
  const failed = db.prepare(
    `UPDATE client_codes SET failed = failed + 1,
       locked_at = CASE WHEN failed + 1 >= ? THEN ? ELSE locked_at END
     WHERE case_id = ? RETURNING locked_at`,
  );
  const passed = db.prepare('UPDATE client_codes SET failed = 0 WHERE case_id = ?');
  const insertSession = db.prepare(
    'INSERT INTO client_sessions (id_hash, case_id, created_at, seen_at, expires_at) VALUES (?, ?, ?, ?, ?)',
  );
  // Touching seen_at and reading the case is one statement: an idle or old session finds nothing
  const touch = db.prepare(
    `UPDATE client_sessions SET seen_at = ? WHERE id_hash = ? AND seen_at > ? AND expires_at > ?
     RETURNING case_id`,
  );
  const removeSession = db.prepare('DELETE FROM client_sessions WHERE id_hash = ?');
  const dropOld = db.prepare('DELETE FROM client_sessions WHERE seen_at <= ? OR expires_at <= ?');
  const downloadsOf = db.prepare('SELECT client_downloads AS allowed FROM cases WHERE id = ?');
  const records = db.prepare(
    `SELECT s.id AS sealId, s.protocol_no AS protocolNo, p.mode, s.tsa_gen_time AS sealedAt
     FROM seals s JOIN captures p ON p.id = s.capture_id
     WHERE p.case_id = ? ORDER BY s.created_at DESC`,
  );
  // Ownership first, so another case's record is never decrypted
  const ownSeal = db.prepare(
    'SELECT 1 FROM seals s JOIN captures p ON p.id = s.capture_id WHERE s.id = ? AND p.case_id = ?',
  );
  const dummy = hash(randomBytes(32).toString('hex'));

  const endSession = (req: Request, res: Response) => {
    const sid: unknown = req.cookies?.[COOKIE];
    if (typeof sid === 'string') removeSession.run(sha256Hex(sid));
    res.clearCookie(COOKIE, { httpOnly: true, sameSite: 'strict', secure, path: '/' });
  };

  const requireClient: RequestHandler = (req, _res, next) => {
    const sid: unknown = req.cookies?.[COOKIE];
    const now = Date.now();
    const row =
      typeof sid === 'string'
        ? (touch.get(
            new Date(now).toISOString(),
            sha256Hex(sid),
            new Date(now - IDLE_MS).toISOString(),
            new Date(now).toISOString(),
          ) as { case_id: string } | undefined)
        : undefined;
    if (!row) throw new AppError('UNAUTHENTICATED');
    req.clientCaseId = row.case_id;
    next();
  };
  const ownedSeal = (req: Request) => {
    const id = String(req.params.id);
    if (!ownSeal.get(id, req.clientCaseId)) throw new AppError('NOT_FOUND');
    return sealFor(id)!;
  };
  const requireDownloads: RequestHandler = (req, _res, next) => {
    const { allowed } = downloadsOf.get(req.clientCaseId) as { allowed: number };
    if (!allowed) throw new AppError('FORBIDDEN');
    next();
  };
  const fileName = (protocolNo: string, ext: string) => `${protocolNo.replaceAll('/', '-')}.${ext}`;

  const router = Router();

  // Caseworker side: the code is shown once and given to her in person
  router.post('/cases/:id/client-code', requireSession, async (req, res) => {
    const caseId = String(req.params.id);
    const found = caseCodeOf.get(caseId) as { code: string } | undefined;
    if (!found) throw new AppError('NOT_FOUND');
    const secret = `${group()}-${group()}`;
    const codeHash = await hash(secret);
    db.transaction(() => {
      upsertCode.run(caseId, codeHash, req.caseworkerId, new Date().toISOString());
      endCaseSessions.run(caseId); // an old code's session never outlives it
    })();
    audit(req.caseworkerId!, 'client.code.create', caseId);
    res.json({ code: `${found.code}-${secret}` } satisfies CreateClientCodeResponse);
  });

  router.post('/cases/:id/client-code/cancel', requireSession, (req, res) => {
    const caseId = String(req.params.id);
    if (!caseCodeOf.get(caseId)) throw new AppError('NOT_FOUND');
    db.transaction(() => {
      deleteCode.run(caseId);
      endCaseSessions.run(caseId);
    })();
    audit(req.caseworkerId!, 'client.code.cancel', caseId);
    res.sendStatus(204);
  });

  router.post('/cases/:id/client-downloads', requireSession, (req, res) => {
    const { allowed } = parse(clientDownloadsRequest, req.body);
    const caseId = String(req.params.id);
    if (!setDownloads.run(allowed ? 1 : 0, caseId).changes) throw new AppError('NOT_FOUND');
    audit(req.caseworkerId!, allowed ? 'client.downloads.allow' : 'client.downloads.deny', caseId);
    res.sendStatus(204);
  });

  // Her side. Wrong, locked and unknown codes get the same answer and take the same time
  router.post('/client/login', limit(60_000, 5), async (req, res) => {
    const { code } = parse(clientLoginRequest, req.body);
    const match = CODE.exec(code.replace(/\s+/g, '').toUpperCase());
    const row = match
      ? (codeOf.get(match[1]) as
          { case_id: string; code_hash: string; locked_at: string | null } | undefined)
      : undefined;
    const ok = await verify(row?.code_hash ?? (await dummy), match?.[2] ?? '');
    if (!row || row.locked_at || !ok) {
      if (row && !row.locked_at) {
        const now = new Date().toISOString();
        const after = failed.get(MAX_FAILED, now, row.case_id) as { locked_at: string | null };
        if (after.locked_at) audit('client', 'client.code.locked', row.case_id);
      }
      throw new AppError('CLIENT_CODE_INVALID');
    }
    passed.run(row.case_id);
    const sid = randomBytes(32).toString('base64url');
    const now = Date.now();
    insertSession.run(
      sha256Hex(sid),
      row.case_id,
      new Date(now).toISOString(),
      new Date(now).toISOString(),
      new Date(now + MAX_MS).toISOString(),
    );
    // No Max-Age: the cookie ends with the browser (SPEC §5.5)
    res.cookie(COOKIE, sid, { httpOnly: true, sameSite: 'strict', secure, path: '/' });
    audit('client', 'client.login', row.case_id);
    res.sendStatus(204);
  });

  // Also open without a valid session, so quick exit always clears the cookie
  router.post('/client/logout', (req, res) => {
    endSession(req, res);
    res.sendStatus(204);
  });

  router.get('/client/case', requireClient, (req, res) => {
    const { allowed } = downloadsOf.get(req.clientCaseId) as { allowed: number };
    const { country } = caseKeyOf.get(req.clientCaseId) as { country: Country | null };
    res.json({
      downloadsAllowed: allowed === 1,
      emergencyNumber: emergencyNumber(country),
      records: records.all(req.clientCaseId) as ClientCaseResponse['records'],
    } satisfies ClientCaseResponse);
  });

  router.get('/client/seals/:id', requireClient, (req, res) => {
    const { bundle } = ownedSeal(req);
    const { manifest } = bundle;
    res.json({
      protocolNo: manifest.protocol_no,
      mode: manifest.mode,
      fields: manifest.fields,
    } satisfies ClientRecordResponse);
  });

  router.get('/client/seals/:id/bundle', requireClient, requireDownloads, (req, res) => {
    const { bundle } = ownedSeal(req);
    audit('client', 'client.bundle.download', String(req.params.id));
    res
      .attachment(fileName(bundle.manifest.protocol_no, 'deshmia'))
      .type('application/json')
      .send(JSON.stringify(bundle));
  });

  router.get(
    '/client/seals/:id/certificate.pdf',
    requireClient,
    requireDownloads,
    async (req, res) => {
      const { lang } = parse(certificateQuery, req.query);
      const { bundle, caseCode, recommendedMode } = ownedSeal(req);
      const pdf = await certificatePdf({ bundle, caseCode, recommendedMode, lang, verifyOrigin });
      audit('client', 'client.certificate.download', String(req.params.id));
      res
        .attachment(fileName(bundle.manifest.protocol_no, 'pdf'))
        .type('application/pdf')
        .send(Buffer.from(pdf));
    },
  );

  // Her file (SPEC §5.6): sealed at once as "Received by ASTRA", kept encrypted for the caseworker.
  // She answers the under-18 intimate-content question in the page; on yes nothing is sent (invariant 12)
  router.post(
    '/client/uploads/file',
    requireClient,
    uploadLimit,
    express.raw({ type: () => true, limit: UPLOAD_MAX_BYTES }),
    async (req, res) => {
      const caseId = req.clientCaseId!;
      const mediaType = (req.get('content-type') ?? '').split(';')[0]!.trim().toLowerCase();
      const bytes: unknown = req.body;
      if (
        !(INTAKE_MEDIA_TYPES as readonly string[]).includes(mediaType) ||
        !Buffer.isBuffer(bytes) ||
        bytes.length === 0
      ) {
        throw new AppError('VALIDATION');
      }
      const fileSha256 = createHash('sha256').update(bytes).digest('hex');
      const content: ManifestContent = {
        mode: 'intake',
        fields: {
          file_sha256: fileSha256,
          size_bytes: bytes.length,
          media_type: mediaType as (typeof INTAKE_MEDIA_TYPES)[number],
          platform: 'other', // the caseworker sorts it later
        },
        not_revealed: [],
        captured_at: new Date().toISOString(),
      };
      const { wrapped_key } = caseKeyOf.get(caseId) as { wrapped_key: Buffer };
      const target = `urn:sha256:${fileSha256}`;
      const sealed = await sealReceived('client', caseId, wrapped_key, 'intake', target, {
        content,
      });
      const id = randomBytes(16).toString('hex');
      const body = encrypt(keyOf(caseId), bytes, id);
      insertUpload.run(
        id,
        caseId,
        'file',
        body,
        mediaType,
        bytes.length,
        null,
        sealed.captureId,
        content.captured_at,
      );
      audit('client', 'client.upload.file', id);
      res.sendStatus(204);
    },
  );

  // Her link: only stored; the caseworker captures it properly later
  router.post('/client/uploads/link', requireClient, uploadLimit, (req, res) => {
    const { url } = parse(clientLinkRequest, req.body);
    const caseId = req.clientCaseId!;
    const id = randomBytes(16).toString('hex');
    const body = encrypt(keyOf(caseId), Buffer.from(url), id);
    insertUpload.run(
      id,
      caseId,
      'link',
      body,
      null,
      null,
      guessPlatform(url),
      null,
      new Date().toISOString(),
    );
    audit('client', 'client.upload.link', id);
    res.sendStatus(204);
  });

  // Danger (SPEC §5.6): the alert goes at once; her location, if she allows it, may follow
  router.post('/client/alert', requireClient, alertLimit, (req, res) => {
    const caseId = req.clientCaseId!;
    const id = randomBytes(16).toString('hex');
    const located = alertLocation.safeParse(req.body);
    const enc = located.success ? locationEnc(caseId, id, located.data) : null;
    insertAlert.run(id, caseId, enc, new Date().toISOString());
    audit('client', 'client.alert', id);
    res.json({ id } satisfies CreateAlertResponse);
  });

  router.post('/client/alert/:id/location', requireClient, alertLimit, (req, res) => {
    const location = parse(alertLocation, req.body);
    const caseId = req.clientCaseId!;
    const id = String(req.params.id);
    const since = new Date(Date.now() - ALERT_LOCATION_MS).toISOString();
    if (!locateAlert.run(locationEnc(caseId, id, location), id, caseId, since).changes) {
      throw new AppError('NOT_FOUND');
    }
    res.sendStatus(204);
  });

  // Staff: the last 7 days of alerts, newest first; unseen ones are the urgent banner
  router.get('/alerts', requireSession, (_req, res) => {
    type Row = {
      id: string;
      case_id: string;
      location_enc: Buffer | null;
      created_at: string;
      seen_at: string | null;
      code: string;
      wrapped_key: Buffer;
    };
    const alerts = (recentAlerts.all() as Row[]).map((a) => ({
      id: a.id,
      caseId: a.case_id,
      caseCode: a.code,
      createdAt: a.created_at,
      seenAt: a.seen_at,
      location: a.location_enc
        ? (JSON.parse(
            decrypt(decrypt(masterKey, a.wrapped_key, a.case_id), a.location_enc, a.id).toString(),
          ) as AlertLocation)
        : null,
    }));
    res.json({ alerts } satisfies AlertsResponse);
  });

  router.post('/alerts/:id/seen', requireSession, (req, res) => {
    const id = String(req.params.id);
    if (seeAlert.run(new Date().toISOString(), req.caseworkerId, id).changes) {
      audit(req.caseworkerId!, 'alert.seen', id);
    }
    res.sendStatus(204);
  });

  // Staff: her file, decrypted for viewing; images inline, anything else as a download
  router.get('/cases/:id/uploads/:uid/file', requireSession, (req, res) => {
    const caseId = String(req.params.id);
    const id = String(req.params.uid);
    const row = fileOf.get(id, caseId) as { body_enc: Buffer; media_type: string } | undefined;
    if (!row) throw new AppError('NOT_FOUND');
    markOpened.run(new Date().toISOString(), id, caseId);
    audit(req.caseworkerId!, 'client.upload.open', id);
    const inline = row.media_type.startsWith('image/');
    res
      .set('Content-Security-Policy', "default-src 'none'; img-src 'self'; sandbox")
      .set(
        'Content-Disposition',
        inline ? 'inline' : `attachment; filename="file-${id.slice(0, 8)}"`,
      )
      .type(row.media_type)
      .send(decrypt(keyOf(caseId), row.body_enc, id));
  });

  // The caseworker organizes: opened, checked, done, where it comes from, or delete
  router.post('/cases/:id/uploads/:uid', requireSession, (req, res) => {
    const body = parse(uploadActionRequest, req.body);
    const caseId = String(req.params.id);
    const id = String(req.params.uid);
    const now = new Date().toISOString();
    const changed =
      body.action === 'source'
        ? setSource.run(body.source, id, caseId).changes
        : body.action === 'delete'
          ? deleteUpload.run(id, caseId).changes
          : body.action === 'done'
            ? markDone.run(now, now, id, caseId).changes
            : body.action === 'checked'
              ? markChecked.run(now, now, id, caseId).changes
              : markOpened.run(now, id, caseId).changes;
    if (!changed) throw new AppError('NOT_FOUND');
    audit(req.caseworkerId!, `client.upload.${body.action}`, id);
    res.sendStatus(204);
  });

  // After checking a link, the caseworker seals its exact address and the time (SPEC §5.6).
  // Its content needs Capture (X, Telegram) or a screenshot sealed as a file
  router.post('/cases/:id/uploads/:uid/seal', requireSession, async (req, res) => {
    const caseId = String(req.params.id);
    const id = String(req.params.uid);
    const row = linkOf.get(id, caseId) as
      { body_enc: Buffer; capture_id: string | null; source: string | null } | undefined;
    if (!row) throw new AppError('NOT_FOUND');
    if (row.capture_id) throw new AppError('VALIDATION'); // sealed already
    const url = decrypt(keyOf(caseId), row.body_enc, id);
    const fileSha256 = createHash('sha256').update(url).digest('hex');
    const content: ManifestContent = {
      mode: 'intake',
      fields: {
        file_sha256: fileSha256,
        size_bytes: url.length,
        media_type: 'text/plain',
        // The sealed platform list has no X; the caseworker's source stays on the item
        platform: (PLATFORMS as readonly string[]).includes(row.source ?? '')
          ? (row.source as (typeof PLATFORMS)[number])
          : 'other',
      },
      not_revealed: [],
      captured_at: new Date().toISOString(),
    };
    const { wrapped_key } = caseKeyOf.get(caseId) as { wrapped_key: Buffer };
    const target = `urn:sha256:${fileSha256}`;
    const sealed = await sealReceived(req.caseworkerId!, caseId, wrapped_key, 'intake', target, {
      content,
    });
    setCapture.run(sealed.captureId, id, caseId);
    audit(req.caseworkerId!, 'client.upload.seal', id);
    res.json({ sealId: sealed.sealId, status: sealed.status } satisfies SealLinkResponse);
  });

  return {
    router,
    // In the 1-minute sweep: idle and expired sessions leave, and alerts after 7 days (SPEC §5.6)
    sweep(now = Date.now()) {
      dropOld.run(new Date(now - IDLE_MS).toISOString(), new Date(now).toISOString());
      dropAlerts.run(new Date(now - ALERT_KEEP_MS).toISOString());
    },
  };
}
