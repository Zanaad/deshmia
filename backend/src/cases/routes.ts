// Case register, case creation with safety intake, case detail (SPEC §8)
import { randomBytes, randomInt } from 'node:crypto';
import { Router, type RequestHandler } from 'express';
import {
  createCaseRequest,
  type CaseDetailResponse,
  type CaseListResponse,
  type CreateCaseResponse,
  type RecommendedMode,
} from '@deshmia/shared/api-types';
import { encrypt } from '../crypto/case-keys.ts';
import { auditor, type Db } from '../db/index.ts';
import { AppError, parse } from '../errors.ts';

const CODE_CHARS = '23456789ABCDEFGHJKMNPQRSTVWXYZ'; // SPEC §12.1
const newCode = () =>
  `PR-${Array.from({ length: 4 }, () => CODE_CHARS[randomInt(CODE_CHARS.length)]).join('')}`;

export function casesRouter(db: Db, masterKey: Buffer, requireSession: RequestHandler): Router {
  const list = db.prepare(
    `SELECT c.id, c.code, c.created_at AS createdAt, COUNT(s.id) AS sealCount,
       MAX(s.created_at) AS lastSealAt, MAX(s.protocol_no) AS lastProtocolNo
     FROM cases c
     LEFT JOIN captures p ON p.case_id = c.id
     LEFT JOIN seals s ON s.capture_id = p.id
     GROUP BY c.id ORDER BY c.created_at DESC`,
  );
  const codeTaken = db.prepare('SELECT 1 FROM cases WHERE code = ?');
  const insert = db.prepare(
    `INSERT INTO cases (id, code, created_by, consent_at, safety_flags, recommended_mode, wrapped_key, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  const one = db.prepare(
    'SELECT id, code, recommended_mode AS recommendedMode FROM cases WHERE id = ?',
  );
  const captures = db.prepare(
    `SELECT p.id, p.mode, p.status, p.target_url AS targetUrl, p.created_at AS createdAt,
       p.reject_reason AS rejectReason, s.id AS sealId
     FROM captures p LEFT JOIN seals s ON s.capture_id = p.id
     WHERE p.case_id = ? ORDER BY p.created_at DESC`,
  );
  const audit = auditor(db);
  const router = Router();

  router.get('/cases', requireSession, (_req, res) => {
    res.json({ cases: list.all() } as CaseListResponse);
  });

  router.post('/cases', requireSession, (req, res) => {
    const { safety } = parse(createCaseRequest, req.body);
    const id = randomBytes(16).toString('hex');
    let code = newCode();
    while (codeTaken.get(code)) code = newCode();
    // Someone else may know the password or control the email/phone: capturing could alert them (SPEC §8)
    const recommendedMode: RecommendedMode =
      safety.sharedPassword || safety.hisEmailOrPhone ? 'defer' : 'mpc-tls';
    const now = new Date().toISOString();
    const wrappedKey = encrypt(masterKey, randomBytes(32), id); // SPEC §12.3
    insert.run(
      id,
      code,
      req.caseworkerId,
      now,
      JSON.stringify(safety),
      recommendedMode,
      wrappedKey,
      now,
    );
    audit(req.caseworkerId!, 'case.create', id);
    res.json({ id, code, recommendedMode } satisfies CreateCaseResponse);
  });

  router.get('/cases/:id', requireSession, (req, res) => {
    const found = one.get(String(req.params.id)) as
      Omit<CaseDetailResponse, 'captures'> | undefined;
    if (!found) throw new AppError('NOT_FOUND');
    res.json({ ...found, captures: captures.all(found.id) } as CaseDetailResponse);
  });

  return router;
}
