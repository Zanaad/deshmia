// Login, logout, current user, and the Caddy forward_auth target (SPEC §7, §8)
import { Router } from 'express';
import { notImplemented } from '../errors.ts';

export const authRouter = Router();

authRouter.post('/auth/login', notImplemented);
authRouter.post('/auth/logout', notImplemented);
authRouter.get('/auth/me', notImplemented);
// Denies every token until M3 builds the real check
authRouter.get('/auth/capture-token', (_req, res) => {
  res.sendStatus(401);
});
