import Database from 'better-sqlite3';
import { drizzle, type BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import * as schema from './schema.js';

export type CadenceDb = BetterSQLite3Database<typeof schema>;

let instance: CadenceDb | undefined;

/** Open (or replace) the module-level singleton. Idempotent for the same path. */
export function initDb(path: string): CadenceDb {
  const sqlite = new Database(path);
  sqlite.pragma('journal_mode = WAL');
  sqlite.pragma('foreign_keys = ON');
  instance = drizzle(sqlite, { schema });
  return instance;
}

/** Inject an externally-constructed db (used by tests with :memory:). */
export function setDb(db: CadenceDb): void {
  instance = db;
}

/** Returns the singleton; throws if not yet initialized. */
export function getDb(): CadenceDb {
  if (!instance) {
    throw new Error('db not initialized — call initDb(path) or setDb(db) first');
  }
  return instance;
}

/**
 * Legacy: opens a fresh client without storing it.
 * Kept for callers that genuinely want a one-off instance (migrations).
 */
export function openDb(path: string): CadenceDb {
  const sqlite = new Database(path);
  sqlite.pragma('journal_mode = WAL');
  sqlite.pragma('foreign_keys = ON');
  return drizzle(sqlite, { schema });
}
