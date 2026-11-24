// Seal detail, .deshmia bundle and PDF certificate downloads (SPEC §8)
import { Router } from 'express';
import { notImplemented } from '../errors.ts';

export const bundlesRouter = Router();

bundlesRouter.get('/seals/:id', notImplemented);
bundlesRouter.get('/seals/:id/bundle', notImplemented);
bundlesRouter.get('/seals/:id/certificate.pdf', notImplemented);
