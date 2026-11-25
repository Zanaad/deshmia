// Session cookie create/verify/delete, stored as SHA-256 (SPEC §12.4), written in M3
import type { RequestHandler } from 'express';

// No sessions exist before M3, so every guarded route answers 401
export const requireSession: RequestHandler = (_req, res) => {
  res.sendStatus(401);
};
