// Opens SQLite, applies schema.sql and the indexes once (SPEC §10), and the audit log writer
import Database from 'better-sqlite3';
import { mkdirSync, readFileSync } from 'node:fs';
import { dirname } from 'node:path';

export type Db = Database.Database;

// user_version 2: lookups on growing tables
const INDEXES = `
  CREATE INDEX IF NOT EXISTS captures_case ON captures(case_id);
  CREATE INDEX IF NOT EXISTS captures_status ON captures(status);
  CREATE INDEX IF NOT EXISTS cases_created ON cases(created_at);
  CREATE INDEX IF NOT EXISTS sessions_expires ON sessions(expires_at);
  CREATE INDEX IF NOT EXISTS capture_tokens_expires ON capture_tokens(expires_at);
`;

export function openDb(path: string): Db {
  mkdirSync(dirname(path), { recursive: true });
  const db = new Database(path);
  db.pragma('foreign_keys = ON');
  const version = db.pragma('user_version', { simple: true });
  if (version === 0) db.exec(readFileSync(new URL('./schema.sql', import.meta.url), 'utf8'));
  if (Number(version) < 2) {
    db.exec(INDEXES);
    db.pragma('user_version = 2');
  }
  return db;
}

// audit_log: actions and IDs only, never content (SPEC §10)
export function auditor(db: Db) {
  const insert = db.prepare(
    'INSERT INTO audit_log (actor, action, object_id, at) VALUES (?, ?, ?, ?)',
  );
  return (actor: string, action: string, objectId: string | null) =>
    insert.run(actor, action, objectId, new Date().toISOString());
}
