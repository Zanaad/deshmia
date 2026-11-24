// Capture creation (mpc-tls token or witness fetch), polling, abandon (SPEC §5, §8)
import { Router } from 'express';
import { notImplemented } from '../errors.ts';

export const capturesRouter = Router();

capturesRouter.post('/cases/:id/captures', notImplemented);
capturesRouter.get('/captures/:id', notImplemented);
capturesRouter.post('/captures/:id/abandon', notImplemented);
