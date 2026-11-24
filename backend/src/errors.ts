// AppError + error codes (SPEC §9), written in M3
import type { RequestHandler } from 'express';

// M0 placeholder for every endpoint that is not built yet
export const notImplemented: RequestHandler = (_req, res) => {
  res.sendStatus(501);
};
