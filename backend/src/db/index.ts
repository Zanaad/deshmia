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
// user_version 3: admin and caseworker roles, invites
const ROLES = `
  ALTER TABLE caseworkers ADD COLUMN role TEXT NOT NULL DEFAULT 'caseworker'
    CHECK (role IN ('admin','caseworker'));
  ALTER TABLE caseworkers ADD COLUMN must_change_password INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE caseworkers ADD COLUMN deactivated_at TEXT;
  CREATE TABLE invites (
    token_hash TEXT PRIMARY KEY, role TEXT NOT NULL CHECK (role IN ('admin','caseworker')),
    created_by TEXT NOT NULL REFERENCES caseworkers(id),
    created_at TEXT NOT NULL, expires_at TEXT NOT NULL, used_at TEXT
  );
  CREATE INDEX sessions_caseworker ON sessions(caseworker_id);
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
  if (Number(version) < 3) {
    db.transaction(() => db.exec(ROLES))();
    db.pragma('user_version = 3');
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
