// Verifier webhook: secret check, policy, seal (SPEC §5.1 step 7)
import { Router } from 'express';
import { notImplemented } from '../errors.ts';

export const webhookRouter = Router();

webhookRouter.post('/internal/webhook', notImplemented);
