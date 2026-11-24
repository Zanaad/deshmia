// Case register, case creation with safety intake, case detail (SPEC §8)
import { Router } from 'express';
import { notImplemented } from '../errors.ts';

export const casesRouter = Router();

casesRouter.get('/cases', notImplemented);
casesRouter.post('/cases', notImplemented);
casesRouter.get('/cases/:id', notImplemented);
