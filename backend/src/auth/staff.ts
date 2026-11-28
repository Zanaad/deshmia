// Staff accounts: the first admin from .env, invite links, the staff list, deactivation
import { randomBytes } from 'node:crypto';
import { Router } from 'express';
import { hash } from 'argon2';
import {
  acceptInviteRequest,
  createInviteRequest,
  type CreateInviteResponse,
  type Role,
  type StaffResponse,
} from '@deshmia/shared/api-types';
import { auditor, type Db } from '../db/index.ts';
import { AppError, limit, parse } from '../errors.ts';
import { sha256Hex, type Sessions } from './sessions.ts';

const INVITE_TTL_MS = 24 * 3600_000;
const newId = () => randomBytes(16).toString('hex');

// First start only: creates the admin if none exists; the first login must change the password
export async function seedAdmin(db: Db, username?: string, password?: string) {
  if (!username || !password) return false;
  if (db.prepare("SELECT 1 FROM caseworkers WHERE role = 'admin'").get()) return false;
  if (db.prepare('SELECT 1 FROM caseworkers WHERE username = ?').get(username)) return false;
  db.prepare(
    `INSERT INTO caseworkers (id, username, password_hash, created_at, role, must_change_password)
     VALUES (?, ?, ?, ?, 'admin', 1)`,
  ).run(newId(), username, await hash(password), new Date().toISOString());
  return true;
}

export function staffRouter(db: Db, auth: Sessions): Router {
  const audit = auditor(db);
  const insertInvite = db.prepare(
    'INSERT INTO invites (token_hash, role, created_by, created_at, expires_at) VALUES (?, ?, ?, ?, ?)',
  );
  // Single use: marking it used and reading its role happen in one statement
  const useInvite = db.prepare(
    `UPDATE invites SET used_at = ? WHERE token_hash = ? AND used_at IS NULL AND expires_at > ?
     RETURNING role`,
  );
  const nameTaken = db.prepare('SELECT 1 FROM caseworkers WHERE username = ?');
  const insertCaseworker = db.prepare(
    'INSERT INTO caseworkers (id, username, password_hash, created_at, role) VALUES (?, ?, ?, ?, ?)',
  );
  const list = db.prepare(
    `SELECT id, username, role, deactivated_at IS NULL AS active, created_at AS createdAt
     FROM caseworkers ORDER BY created_at`,
  );
  const roleOf = db.prepare('SELECT role FROM caseworkers WHERE id = ? AND deactivated_at IS NULL');
  const activeAdmins = db.prepare(
    "SELECT COUNT(*) AS n FROM caseworkers WHERE role = 'admin' AND deactivated_at IS NULL",
  );
  const markDeactivated = db.prepare('UPDATE caseworkers SET deactivated_at = ? WHERE id = ?');
  const endSessions = db.prepare('DELETE FROM sessions WHERE caseworker_id = ?');
  const dropInvites = db.prepare('DELETE FROM invites WHERE created_by = ? AND used_at IS NULL');
  const deactivate = db.transaction((id: string, now: string) => {
    markDeactivated.run(now, id);
    endSessions.run(id);
    dropInvites.run(id);
  });
  const router = Router();

  router.post('/invites', auth.requireAdmin, (req, res) => {
    const { role } = parse(createInviteRequest, req.body);
    const token = randomBytes(32).toString('base64url');
    const now = Date.now();
    const expiresAt = new Date(now + INVITE_TTL_MS).toISOString();
    insertInvite.run(
      sha256Hex(token),
      role,
      req.caseworkerId,
      new Date(now).toISOString(),
      expiresAt,
    );
    audit(req.caseworkerId!, 'invite.create', null);
    res.json({ token, expiresAt } satisfies CreateInviteResponse);
  });

  // Public: the invite is the credential; a new account is signed in right away
  router.post('/invites/accept', limit(60_000, 5), async (req, res) => {
    const { token, username, password } = parse(acceptInviteRequest, req.body);
    if (nameTaken.get(username)) throw new AppError('USERNAME_TAKEN');
    const passwordHash = await hash(password);
    const now = new Date().toISOString();
    const id = newId();
    db.transaction(() => {
      const invite = useInvite.get(now, sha256Hex(token), now) as { role: Role } | undefined;
      if (!invite) throw new AppError('INVITE_INVALID');
      insertCaseworker.run(id, username, passwordHash, now, invite.role);
    })();
    auth.start(res, id);
    audit(id, 'invite.accept', id);
    res.sendStatus(204);
  });

  router.get('/staff', auth.requireAdmin, (_req, res) => {
    type Row = Omit<StaffResponse['staff'][number], 'active'> & { active: number };
    const staff = (list.all() as Row[]).map((s) => ({ ...s, active: s.active === 1 }));
    res.json({ staff } satisfies StaffResponse);
  });

  router.post('/staff/:id/deactivate', auth.requireAdmin, (req, res) => {
    const id = String(req.params.id);
    const target = roleOf.get(id) as { role: Role } | undefined;
    if (!target) throw new AppError('NOT_FOUND');
    // ASTRA can never lock itself out
    const admins = (activeAdmins.get() as { n: number }).n;
    if (target.role === 'admin' && admins <= 1) throw new AppError('LAST_ADMIN');
    deactivate(id, new Date().toISOString());
    audit(req.caseworkerId!, 'caseworker.deactivate', id);
    res.sendStatus(204);
  });

  return router;
}
