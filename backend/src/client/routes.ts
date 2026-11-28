// Her sticker pack (SPEC §5.5, §5.6): what she sends, her danger alert, and the staff side of both.
// No account, no sign-in: a pack can only add to its case, never show it
import { createHash, randomBytes } from 'node:crypto';
import express, { Router, type RequestHandler } from 'express';
import {
  alertLocation,
  clientLinkRequest,
  findPackRequest,
  guessPlatform,
  packHeaders,
  uploadActionRequest,
  type AlertLocation,
  type AlertsResponse,
  type CreateAlertResponse,
  type FindPackResponse,
  type SealLinkResponse,
} from '@deshmia/shared/api-types';
import { INTAKE_MEDIA_TYPES, PLATFORMS } from '@deshmia/shared/bundle';
import { sha256Hex } from '../auth/sessions.ts';
import { receiver } from '../captures/routes.ts';
import { caseInserter } from '../cases/routes.ts';
import { decrypt, encrypt } from '../crypto/case-keys.ts';
import { auditor, type Db } from '../db/index.ts';
import { AppError, limit, parse } from '../errors.ts';
import type { Sealer } from '../seal/index.ts';
import type { ManifestContent } from '../seal/manifest.ts';

declare global {
  namespace Express {
    interface Request {
      clientCaseId?: string;
    }
  }
}

const UPLOAD_MAX_BYTES = 20 * 1024 * 1024; // SPEC §5.6
const ALERT_KEEP_MS = 7 * 24 * 3600_000; // her location is deleted after 7 days
const ALERT_LOCATION_MS = 10 * 60_000; // her location may follow the alert for 10 minutes
const STICKER_PAGE = 'sticker-page'; // the disabled account that owns pack cases (migration 7)

export interface ClientDeps {
  db: Db;
  masterKey: Buffer;
  seal: Sealer;
  requireSession: RequestHandler;
}

export function clientAccess(deps: ClientDeps) {
  const { db, masterKey, seal, requireSession } = deps;
  const audit = auditor(db);
  const sealReceived = receiver(db, masterKey, seal);
  const newCase = caseInserter(db, masterKey);
  const caseKeyOf = db.prepare('SELECT wrapped_key FROM cases WHERE id = ?');
  const keyOf = (caseId: string) => {
    const { wrapped_key } = caseKeyOf.get(caseId) as { wrapped_key: Buffer };
    return decrypt(masterKey, wrapped_key, caseId);
  };
  const packOf = db.prepare('SELECT case_id FROM packs WHERE code_hash = ?');
  const insertPack = db.prepare(
    'INSERT INTO packs (code_hash, case_id, created_at) VALUES (?, ?, ?)',
  );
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
  // One budget for files and links together (SPEC §5.6); several screenshots at once fit in it
  const uploadLimit = limit(24 * 3600_000, 30, 'case');
  const alertLimit = limit(60_000, 5, 'case');
  const newPackLimit = limit(24 * 3600_000, 5); // per device (IP): new packs open new cases

  // Her pack, from the headers. A pack her browser just named opens a case "from the sticker page"
  const requirePack: RequestHandler = (req, res, next) => {
    const headers = parse(packHeaders, req.headers);
    const codeHash = sha256Hex(headers['x-pack']);
    const found = packOf.get(codeHash) as { case_id: string } | undefined;
    if (found) {
      req.clientCaseId = found.case_id;
      return next();
    }
    if (!headers['x-pack-new']) throw new AppError('PACK_NOT_FOUND');
    newPackLimit(req, res, (err?: unknown) => {
      if (err) return next(err);
      // Two of her first sends may both arrive here: the second joins the first one's case
      const caseId = db.transaction(() => {
        const raced = packOf.get(codeHash) as { case_id: string } | undefined;
        if (raced) return raced.case_id;
        const { id } = newCase(STICKER_PAGE, {}, 'defer', true);
        insertPack.run(codeHash, id, new Date().toISOString());
        audit(STICKER_PAGE, 'case.create', id);
        return id;
      })();
      req.clientCaseId = caseId;
      next();
    });
  };

  const router = Router();

  // Staff: she reads her pack number out on the phone; it finds her case, nothing else
  router.post('/packs/find', requireSession, (req, res) => {
    const { pack } = parse(findPackRequest, req.body);
    const found = packOf.get(sha256Hex(pack)) as { case_id: string } | undefined;
    if (!found) throw new AppError('PACK_NOT_FOUND');
    audit(req.caseworkerId!, 'pack.find', found.case_id);
    res.json({ caseId: found.case_id } satisfies FindPackResponse);
  });

  // Her file (SPEC §5.6): sealed at once as "Received by ASTRA", kept encrypted for the caseworker.
  // She answers the under-18 intimate-content question in the page; on yes nothing is sent (invariant 12)
  router.post(
    '/client/uploads/file',
    requirePack,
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
  router.post('/client/uploads/link', requirePack, uploadLimit, (req, res) => {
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
  router.post('/client/alert', requirePack, alertLimit, (req, res) => {
    const caseId = req.clientCaseId!;
    const id = randomBytes(16).toString('hex');
    const located = alertLocation.safeParse(req.body);
    const enc = located.success ? locationEnc(caseId, id, located.data) : null;
    insertAlert.run(id, caseId, enc, new Date().toISOString());
    audit('client', 'client.alert', id);
    res.json({ id } satisfies CreateAlertResponse);
  });

  router.post('/client/alert/:id/location', requirePack, alertLimit, (req, res) => {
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
    // In the 1-minute sweep: alerts leave after 7 days (SPEC §5.6)
    sweep(now = Date.now()) {
      dropAlerts.run(new Date(now - ALERT_KEEP_MS).toISOString());
    },
  };
}
