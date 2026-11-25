// Capture tokens: issue, check per endpoint, consume (SPEC §7)
import { randomBytes } from 'node:crypto';
import { sha256Hex } from '../auth/sessions.ts';
import type { Db } from '../db/index.ts';

const TTL_MS = 10 * 60_000;
const GATED = /^\/t\/([A-Za-z0-9_-]{43})\/(session|verifier|proxy)$/;

export function captureTokens(db: Db, xApiHost: string | undefined) {
  const insert = db.prepare(
    'INSERT INTO capture_tokens (token_hash, capture_id, expires_at) VALUES (?, ?, ?)',
  );
  const find = db.prepare(
    'SELECT session_started_at, consumed_at, expires_at FROM capture_tokens WHERE token_hash = ?',
  );
  // Only the first /session call wins
  const startSession = db.prepare(
    'UPDATE capture_tokens SET session_started_at = ? WHERE token_hash = ? AND session_started_at IS NULL',
  );
  const consumeToken = db.prepare(
    'UPDATE capture_tokens SET consumed_at = ? WHERE token_hash = ? AND consumed_at IS NULL RETURNING capture_id',
  );
  const consumeForCapture = db.prepare(
    'UPDATE capture_tokens SET consumed_at = ? WHERE capture_id = ? AND consumed_at IS NULL',
  );

  return {
    issue(captureId: string, now = new Date()) {
      const token = randomBytes(32).toString('base64url');
      const expiresAt = new Date(now.getTime() + TTL_MS).toISOString();
      insert.run(sha256Hex(token), captureId, expiresAt);
      return { token, expiresAt };
    },
    // forwardedUri is Caddy's X-Forwarded-Uri: /t/<token>/<endpoint>?<query>
    check(forwardedUri: string, now = new Date()): boolean {
      const url = URL.parse(forwardedUri, 'http://gate');
      const match = url && GATED.exec(url.pathname);
      if (!url || !match) return false;
      const [, token, endpoint] = match as unknown as [string, string, string];
      const hash = sha256Hex(token);
      const at = now.toISOString();
      const row = find.get(hash) as
        | { session_started_at: string | null; consumed_at: string | null; expires_at: string }
        | undefined;
      if (!row || row.consumed_at || row.expires_at <= at) return false;
      if (endpoint === 'session') return startSession.run(at, hash).changes === 1;
      if (!row.session_started_at) return false;
      // No open relay: the proxy only reaches X's API host
      return endpoint === 'verifier' || (!!xApiHost && url.searchParams.get('token') === xApiHost);
    },
    // Called once per webhook, whatever the policy result (M3b); returns the capture
    consume(token: string, now = new Date()): string | undefined {
      const row = consumeToken.get(now.toISOString(), sha256Hex(token)) as
        { capture_id: string } | undefined;
      return row?.capture_id;
    },
    consumeForCapture(captureId: string, now = new Date()) {
      consumeForCapture.run(now.toISOString(), captureId);
    },
  };
}
export type CaptureTokens = ReturnType<typeof captureTokens>;
