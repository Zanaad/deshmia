// Login, logout, current user, and the Caddy forward_auth target (SPEC §7, §8)
import { randomBytes } from 'node:crypto';
import { Router } from 'express';
import { hash, verify } from 'argon2';
import { loginRequest, type MeResponse } from '@deshmia/shared/api-types';
import type { CaptureTokens } from '../captures/tokens.ts';
import { auditor, type Db } from '../db/index.ts';
import { AppError, limit, parse } from '../errors.ts';
import type { Sessions } from './sessions.ts';

export function authRouter(db: Db, auth: Sessions, tokens: CaptureTokens): Router {
  const byName = db.prepare('SELECT id, password_hash FROM caseworkers WHERE username = ?');
  const nameOf = db.prepare('SELECT username FROM caseworkers WHERE id = ?');
  const audit = auditor(db);
  // Unknown usernames still cost one verify, so timing does not reveal which names exist
  const dummy = hash(randomBytes(32).toString('hex'));
  const router = Router();

  router.post('/auth/login', limit(60_000, 5), async (req, res) => {
    const { username, password } = parse(loginRequest, req.body);
    const row = byName.get(username) as { id: string; password_hash: string } | undefined;
    const ok = await verify(row?.password_hash ?? (await dummy), password);
    if (!row || !ok) throw new AppError('BAD_CREDENTIALS');
    auth.start(res, row.id);
    audit(row.id, 'login', null);
    res.sendStatus(204);
  });

  router.post('/auth/logout', auth.require, (req, res) => {
    auth.end(req, res);
    res.sendStatus(204);
  });

  router.get('/auth/me', auth.require, (req, res) => {
    const { username } = nameOf.get(req.caseworkerId) as MeResponse;
    res.json({ username } satisfies MeResponse);
  });

  // Caddy forward_auth (SPEC §7): the token is in X-Forwarded-Uri, which is never logged
  router.get('/auth/capture-token', limit(60_000, 60), (req, res) => {
    res.sendStatus(tokens.check(req.get('X-Forwarded-Uri') ?? '') ? 200 : 401);
  });

  return router;
}
