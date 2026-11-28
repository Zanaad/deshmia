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
// user_version 4: her access code and her sessions (SPEC §5.5); no name, no contact data
const CLIENT_ACCESS = `
  ALTER TABLE cases ADD COLUMN client_downloads INTEGER NOT NULL DEFAULT 0;
  CREATE TABLE client_codes (
    case_id TEXT PRIMARY KEY REFERENCES cases(id),
    code_hash TEXT NOT NULL,             -- Argon2id of the secret part
    failed INTEGER NOT NULL DEFAULT 0, locked_at TEXT,
    created_by TEXT NOT NULL REFERENCES caseworkers(id), created_at TEXT NOT NULL
  );
  CREATE TABLE client_sessions (
    id_hash TEXT PRIMARY KEY,            -- SHA-256 of the cookie value
    case_id TEXT NOT NULL REFERENCES cases(id),
    created_at TEXT NOT NULL, seen_at TEXT NOT NULL, expires_at TEXT NOT NULL
  );
  CREATE INDEX client_sessions_case ON client_sessions(case_id);
  CREATE INDEX client_sessions_expires ON client_sessions(expires_at);
`;
// user_version 5: what she sends, her danger alerts, under-18 cases and her country (SPEC §5.6)
const CLIENT_UPLOADS = `
  ALTER TABLE cases ADD COLUMN client_under18 INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE cases ADD COLUMN country TEXT;
  CREATE TABLE client_uploads (
    id TEXT PRIMARY KEY, case_id TEXT NOT NULL REFERENCES cases(id),
    kind TEXT NOT NULL CHECK (kind IN ('file','link')),
    body_enc BLOB NOT NULL,              -- the file or the link, AES-256-GCM with the case key (aad = id)
    media_type TEXT, size_bytes INTEGER, platform TEXT,
    capture_id TEXT REFERENCES captures(id),
    created_at TEXT NOT NULL, opened_at TEXT, done_at TEXT
  );
  CREATE INDEX client_uploads_case ON client_uploads(case_id, created_at);
  CREATE TABLE danger_alerts (
    id TEXT PRIMARY KEY, case_id TEXT NOT NULL REFERENCES cases(id),
    location_enc BLOB,                   -- {lat,lng,accuracy}, case key (aad = id); null if she declined
    created_at TEXT NOT NULL, seen_at TEXT, seen_by TEXT
  );
  CREATE INDEX danger_alerts_created ON danger_alerts(created_at);
`;
// user_version 6: the caseworker organizes what she sent: where it comes from, and checked
const CLIENT_UPLOADS_ORGANIZED = `
  ALTER TABLE client_uploads ADD COLUMN source TEXT;
  ALTER TABLE client_uploads ADD COLUMN checked_at TEXT;
`;

// user_version 7: her sticker pack replaces her access code (SPEC §5.5). Packs open a case
// created by the "sticker page", a disabled account that can never sign in
const PACKS = `
  INSERT INTO caseworkers (id, username, password_hash, created_at, role, deactivated_at)
    VALUES ('sticker-page', 'sticker-page', '!', strftime('%Y-%m-%dT%H:%M:%fZ'), 'caseworker',
      strftime('%Y-%m-%dT%H:%M:%fZ'));
  ALTER TABLE cases ADD COLUMN from_pack INTEGER NOT NULL DEFAULT 0;
  CREATE TABLE packs (
    code_hash TEXT PRIMARY KEY,          -- SHA-256 of the pack name
    case_id TEXT UNIQUE NOT NULL REFERENCES cases(id), created_at TEXT NOT NULL
  );
  DROP TABLE client_sessions;
  DROP TABLE client_codes;
  ALTER TABLE cases DROP COLUMN client_downloads;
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
  if (Number(version) < 4) {
    db.transaction(() => db.exec(CLIENT_ACCESS))();
    db.pragma('user_version = 4');
  }
  if (Number(version) < 5) {
    db.transaction(() => db.exec(CLIENT_UPLOADS))();
    db.pragma('user_version = 5');
  }
  if (Number(version) < 6) {
    db.transaction(() => db.exec(CLIENT_UPLOADS_ORGANIZED))();
    db.pragma('user_version = 6');
  }
  if (Number(version) < 7) {
    db.transaction(() => db.exec(PACKS))();
    db.pragma('user_version = 7');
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
