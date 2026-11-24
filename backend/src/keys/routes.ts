// Public signing keys, same JSON as keys.json (SPEC §13.2)
import { Router } from 'express';
import { notImplemented } from '../errors.ts';

export const keysRouter = Router();

keysRouter.get('/keys', notImplemented);
