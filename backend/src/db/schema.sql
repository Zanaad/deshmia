-- Dëshmia schema (SPEC §10)
PRAGMA foreign_keys = ON;
PRAGMA journal_mode = WAL;

CREATE TABLE caseworkers (
  id TEXT PRIMARY KEY, username TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL, created_at TEXT NOT NULL
);
CREATE TABLE sessions (
  id_hash TEXT PRIMARY KEY,            -- SHA-256 of the cookie value
  caseworker_id TEXT NOT NULL REFERENCES caseworkers(id),
  created_at TEXT NOT NULL, expires_at TEXT NOT NULL
);
CREATE TABLE cases (
  id TEXT PRIMARY KEY, code TEXT UNIQUE NOT NULL,
  created_by TEXT NOT NULL REFERENCES caseworkers(id),
  consent_at TEXT NOT NULL,
  safety_flags TEXT NOT NULL,          -- JSON {sharedPassword, hisEmailOrPhone, safeNow}
  recommended_mode TEXT NOT NULL CHECK (recommended_mode IN ('mpc-tls','defer')),
  wrapped_key BLOB NOT NULL,           -- §12.3
  created_at TEXT NOT NULL
);
CREATE TABLE captures (
  id TEXT PRIMARY KEY, case_id TEXT NOT NULL REFERENCES cases(id),
  mode TEXT NOT NULL CHECK (mode IN ('mpc-tls','witness','intake')),
  target_url TEXT NOT NULL,            -- intake: urn:sha256:<hex>
  status TEXT NOT NULL CHECK (status IN ('pending','sealed','rejected','expired','abandoned')),
  server_name TEXT, verifier_session_id TEXT,
  revealed_enc BLOB,                   -- §12.3
  reject_reason TEXT, tsa_attempts INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL, received_at TEXT
);
CREATE TABLE capture_tokens (
  token_hash TEXT PRIMARY KEY,
  capture_id TEXT UNIQUE NOT NULL REFERENCES captures(id),
  expires_at TEXT NOT NULL, session_started_at TEXT, consumed_at TEXT
);
CREATE TABLE signing_keys (
  key_id TEXT PRIMARY KEY, public_jwk TEXT NOT NULL, thumbprint TEXT NOT NULL,
  created_at TEXT NOT NULL, retired_at TEXT
);
CREATE TABLE seals (
  id TEXT PRIMARY KEY, capture_id TEXT UNIQUE NOT NULL REFERENCES captures(id),
  protocol_no TEXT UNIQUE NOT NULL,
  manifest_jcs TEXT NOT NULL,          -- encrypted, §12.3
  manifest_sha256 TEXT NOT NULL,
  signature_b64 TEXT NOT NULL, key_id TEXT NOT NULL REFERENCES signing_keys(key_id),
  tsa_name TEXT NOT NULL, tsa_response_b64 TEXT NOT NULL, tsa_gen_time TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE audit_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT, actor TEXT NOT NULL,
  action TEXT NOT NULL, object_id TEXT, at TEXT NOT NULL
);
