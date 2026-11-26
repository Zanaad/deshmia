// Capture expiry, lazily on GET and in a 1-minute sweep (SPEC §5.3)
import type { Db } from '../db/index.ts';

// pending + token expired + no webhook received -> expired
const EXPIRABLE = `status = 'pending' AND received_at IS NULL
  AND id IN (SELECT capture_id FROM capture_tokens WHERE expires_at <= ?)`;

export function captureStatus(db: Db) {
  const expireOne = db.prepare(
    `UPDATE captures SET status = 'expired' WHERE id = ? AND ${EXPIRABLE}`,
  );
  const expireAll = db.prepare(`UPDATE captures SET status = 'expired' WHERE ${EXPIRABLE}`);
  const dropSessions = db.prepare('DELETE FROM sessions WHERE expires_at <= ?');
  return {
    expire(captureId: string, now = new Date()) {
      expireOne.run(captureId, now.toISOString());
    },
    // The TSA retry joins this sweep in M4, when captures can seal
    sweep(now = new Date()) {
      expireAll.run(now.toISOString());
      dropSessions.run(now.toISOString());
    },
  };
}
export type CaptureStatusOps = ReturnType<typeof captureStatus>;
