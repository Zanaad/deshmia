// Session cookie create/verify/delete, stored as SHA-256 (SPEC §12.4)
import { createHash, randomBytes } from 'node:crypto';
import type { Request, RequestHandler, Response } from 'express';
import type { Db } from '../db/index.ts';
import { AppError } from '../errors.ts';

declare global {
  namespace Express {
    interface Request {
      caseworkerId?: string;
    }
  }
}

const COOKIE = 'deshmia_sid';
const TTL_MS = 8 * 3600_000; // absolute, not sliding
export const sha256Hex = (s: string) => createHash('sha256').update(s).digest('hex');
const sidOf = (req: Request): unknown => req.cookies?.[COOKIE];

export function sessions(db: Db, secure: boolean) {
  const insert = db.prepare(
    'INSERT INTO sessions (id_hash, caseworker_id, created_at, expires_at) VALUES (?, ?, ?, ?)',
  );
  const find = db.prepare(
    'SELECT caseworker_id FROM sessions WHERE id_hash = ? AND expires_at > ?',
  );
  const remove = db.prepare('DELETE FROM sessions WHERE id_hash = ?');

  const require: RequestHandler = (req, _res, next) => {
    const sid = sidOf(req);
    const row =
      typeof sid === 'string'
        ? (find.get(sha256Hex(sid), new Date().toISOString()) as
            { caseworker_id: string } | undefined)
        : undefined;
    if (!row) throw new AppError('UNAUTHENTICATED');
    req.caseworkerId = row.caseworker_id;
    next();
  };

  return {
    require,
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
