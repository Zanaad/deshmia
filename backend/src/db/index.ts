// Opens SQLite and applies schema.sql once (SPEC §10)
import Database from 'better-sqlite3';
import { mkdirSync, readFileSync } from 'node:fs';
import { dirname } from 'node:path';

export type Db = Database.Database;

export function openDb(path: string): Db {
  mkdirSync(dirname(path), { recursive: true });
  const db = new Database(path);
  db.pragma('foreign_keys = ON');
  if (db.pragma('user_version', { simple: true }) === 0) {
    db.exec(readFileSync(new URL('./schema.sql', import.meta.url), 'utf8'));
    db.pragma('user_version = 1');
  }
  return db;
}
