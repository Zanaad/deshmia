// Session cookie create/verify/delete, stored as SHA-256 (SPEC §12.4)
import { createHash, randomBytes } from 'node:crypto';
import type { Request, RequestHandler, Response } from 'express';
import type { Role } from '@deshmia/shared/api-types';
import type { Db } from '../db/index.ts';
import { AppError } from '../errors.ts';

declare global {
  namespace Express {
    interface Request {
      caseworkerId?: string;
      role?: Role;
    }
  }
}

const COOKIE = 'deshmia_sid';
const TTL_MS = 8 * 3600_000; // absolute, not sliding
export const sha256Hex = (s: string) => createHash('sha256').update(s).digest('hex');
const sidOf = (req: Request): unknown => req.cookies?.[COOKIE];
// Reachable before a forced password change
const OPEN_PATHS = ['/auth/me', '/auth/password', '/auth/logout'];

export function sessions(db: Db, secure: boolean) {
  const insert = db.prepare(
    'INSERT INTO sessions (id_hash, caseworker_id, created_at, expires_at) VALUES (?, ?, ?, ?)',
  );
  const find = db.prepare(
    `SELECT s.caseworker_id, c.role, c.must_change_password FROM sessions s
     JOIN caseworkers c ON c.id = s.caseworker_id
     WHERE s.id_hash = ? AND s.expires_at > ? AND c.deactivated_at IS NULL`,
  );
  const remove = db.prepare('DELETE FROM sessions WHERE id_hash = ?');
  const removeOthers = db.prepare('DELETE FROM sessions WHERE caseworker_id = ? AND id_hash != ?');

  const require: RequestHandler = (req, _res, next) => {
    const sid = sidOf(req);
    const row =
      typeof sid === 'string'
        ? (find.get(sha256Hex(sid), new Date().toISOString()) as
            { caseworker_id: string; role: Role; must_change_password: number } | undefined)
        : undefined;
    if (!row) throw new AppError('UNAUTHENTICATED');
    if (row.must_change_password && !OPEN_PATHS.includes(req.path)) {
      throw new AppError('PASSWORD_CHANGE_REQUIRED');
    }
    req.caseworkerId = row.caseworker_id;
    req.role = row.role;
    next();
  };
  const requireAdmin: RequestHandler = (req, res, next) =>
    require(req, res, () => {
      if (req.role !== 'admin') throw new AppError('FORBIDDEN');
      next();
    });

  return {
    require,
    requireAdmin,
    // After a password change, every other device is signed out
    endOthers(req: Request) {
      removeOthers.run(req.caseworkerId, sha256Hex(String(sidOf(req))));
    },
    start(res: Response, caseworkerId: string) {
      const sid = randomBytes(32).toString('base64url');
      const now = Date.now();
      insert.run(
        sha256Hex(sid),
        caseworkerId,
        new Date(now).toISOString(),
        new Date(now + TTL_MS).toISOString(),
      );
      res.cookie(COOKIE, sid, {
        httpOnly: true,
        sameSite: 'strict',
        secure,
        path: '/',
        maxAge: TTL_MS,
      });
    },
    end(req: Request, res: Response) {
      const sid = sidOf(req);
      if (typeof sid === 'string') remove.run(sha256Hex(sid));
      res.clearCookie(COOKIE, { httpOnly: true, sameSite: 'strict', secure, path: '/' });
    },
  };
}
export type Sessions = ReturnType<typeof sessions>;
