// Case register, case creation with safety intake, case detail, case settings (SPEC §8)
import { randomBytes, randomInt } from 'node:crypto';
import { Router, type RequestHandler } from 'express';
import {
  caseSettingsRequest,
  createCaseRequest,
  type CaseDetailResponse,
  type CaseListResponse,
  type Country,
  type CreateCaseResponse,
  type FromHerItem,
  type LinkPlatform,
  type RecommendedMode,
  type Source,
} from '@deshmia/shared/api-types';
import { CODE_CHARS } from '@deshmia/shared/api-types';
import { decrypt, encrypt } from '../crypto/case-keys.ts';
import { auditor, type Db } from '../db/index.ts';
import { AppError, parse } from '../errors.ts';

export const newCaseCode = () =>
  `PR-${Array.from({ length: 4 }, () => CODE_CHARS[randomInt(CODE_CHARS.length)]).join('')}`;

// One case row; also used by her sticker pack, which opens a case as the "sticker-page" account
export function caseInserter(db: Db, masterKey: Buffer) {
  const codeTaken = db.prepare('SELECT 1 FROM cases WHERE code = ?');
  const insert = db.prepare(
    `INSERT INTO cases (id, code, created_by, consent_at, safety_flags, recommended_mode, wrapped_key,
       created_at, from_pack) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  return (createdBy: string, safety: object, mode: RecommendedMode, fromPack: boolean) => {
    const id = randomBytes(16).toString('hex');
    let code = newCaseCode();
    while (codeTaken.get(code)) code = newCaseCode();
    const now = new Date().toISOString();
    const wrappedKey = encrypt(masterKey, randomBytes(32), id); // SPEC §12.3
    insert.run(
      id,
      code,
      createdBy,
      now,
      JSON.stringify(safety),
      mode,
      wrappedKey,
      now,
      fromPack ? 1 : 0,
    );
    return { id, code };
  };
}

export function casesRouter(db: Db, masterKey: Buffer, requireSession: RequestHandler): Router {
  const list = db.prepare(
    `SELECT c.id, c.code, c.created_at AS createdAt, c.from_pack AS fromPack, COUNT(s.id) AS sealCount,
       MAX(s.created_at) AS lastSealAt, MAX(s.protocol_no) AS lastProtocolNo
     FROM cases c
     LEFT JOIN captures p ON p.case_id = c.id
     LEFT JOIN seals s ON s.capture_id = p.id
     GROUP BY c.id ORDER BY c.created_at DESC`,
  );
  const insert = caseInserter(db, masterKey);
  const one = db.prepare(
    `SELECT id, code, recommended_mode AS recommendedMode, from_pack, client_under18, country,
       wrapped_key FROM cases WHERE id = ?`,
  );
  const captures = db.prepare(
    `SELECT p.id, p.mode, p.status, p.target_url AS targetUrl, p.created_at AS createdAt,
       p.reject_reason AS rejectReason, s.id AS sealId
     FROM captures p LEFT JOIN seals s ON s.capture_id = p.id
     WHERE p.case_id = ? ORDER BY p.created_at DESC`,
  );
  // What she sent (SPEC §5.6). File bodies stay out of the list; only links are read
  const fromHer = db.prepare(
    `SELECT u.id, u.kind, CASE WHEN u.kind = 'link' THEN u.body_enc END AS link_enc,
       u.media_type, u.size_bytes, u.platform, u.created_at, u.opened_at, u.done_at, u.source, u.checked_at,
       s.id AS seal_id
     FROM client_uploads u LEFT JOIN seals s ON s.capture_id = u.capture_id
     WHERE u.case_id = ? ORDER BY u.created_at DESC`,
  );
  const saveSettings = db.prepare('UPDATE cases SET client_under18 = ?, country = ? WHERE id = ?');
  const audit = auditor(db);
  const router = Router();

  router.get('/cases', requireSession, (_req, res) => {
    type Row = Omit<CaseListResponse['cases'][number], 'fromPack'> & { fromPack: number };
    const cases = (list.all() as Row[]).map((c) => ({ ...c, fromPack: c.fromPack === 1 }));
    res.json({ cases } satisfies CaseListResponse);
  });

  router.post('/cases', requireSession, (req, res) => {
    const { safety } = parse(createCaseRequest, req.body);
    // Someone else may know the password or control the email/phone: capturing could alert them (SPEC §8)
    const recommendedMode: RecommendedMode =
      safety.sharedPassword || safety.hisEmailOrPhone ? 'defer' : 'mpc-tls';
    const { id, code } = insert(req.caseworkerId!, safety, recommendedMode, false);
    audit(req.caseworkerId!, 'case.create', id);
    res.json({ id, code, recommendedMode } satisfies CreateCaseResponse);
  });

  router.get('/cases/:id', requireSession, (req, res) => {
    const found = one.get(String(req.params.id)) as
      | (Pick<CaseDetailResponse, 'id' | 'code' | 'recommendedMode'> & {
          from_pack: number;
          client_under18: number;
          country: Country | null;
          wrapped_key: Buffer;
        })
      | undefined;
    if (!found) throw new AppError('NOT_FOUND');
    const { from_pack, client_under18, country, wrapped_key } = found;
    type Upload = {
      id: string;
      kind: 'file' | 'link';
      link_enc: Buffer | null;
      media_type: string | null;
      size_bytes: number | null;
      platform: LinkPlatform | null;
      created_at: string;
      opened_at: string | null;
      source: Source | null;
      checked_at: string | null;
      done_at: string | null;
      seal_id: string | null;
    };
    const uploads = fromHer.all(found.id) as Upload[];
    const caseKey = uploads.some((u) => u.link_enc)
      ? decrypt(masterKey, wrapped_key, found.id)
      : undefined;
    res.json({
      id: found.id,
      code: found.code,
      recommendedMode: found.recommendedMode,
      captures: captures.all(found.id) as CaseDetailResponse['captures'],
      fromPack: from_pack === 1,
      under18: client_under18 === 1,
      country,
      fromHer: uploads.map((u): FromHerItem => ({
        id: u.id,
        kind: u.kind,
        mediaType: u.media_type,
        sizeBytes: u.size_bytes,
        url: u.link_enc ? decrypt(caseKey!, u.link_enc, u.id).toString() : null,
        platform: u.platform,
        sealId: u.seal_id,
        createdAt: u.created_at,
        openedAt: u.opened_at,
        source: u.source,
        checkedAt: u.checked_at,
        doneAt: u.done_at,
      })),
    } satisfies CaseDetailResponse);
  });

  // Under 18 (invariant 12) and her country, for the danger button's number (SPEC §5.6)
  router.post('/cases/:id/settings', requireSession, (req, res) => {
    const { under18, country } = parse(caseSettingsRequest, req.body);
    const id = String(req.params.id);
    if (!saveSettings.run(under18 ? 1 : 0, country, id).changes) throw new AppError('NOT_FOUND');
    audit(req.caseworkerId!, 'case.settings', id);
    res.sendStatus(204);
  });

  return router;
}
