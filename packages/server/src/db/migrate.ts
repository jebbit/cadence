import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { config } from '../config.js';

const migrationsFolder = resolve(
  dirname(fileURLToPath(import.meta.url)),
  'migrations',
);

export function runMigrations(dbPath: string = config.dbPath): void {
  mkdirSync(dirname(dbPath), { recursive: true });
  const sqlite = new Database(dbPath);
  sqlite.pragma('foreign_keys = ON');
  const db = drizzle(sqlite);
  migrate(db, { migrationsFolder });
  sqlite.close();
}

// Allow `tsx src/db/migrate.ts` to invoke this directly.
if (import.meta.url === `file://${process.argv[1]}`) {
  runMigrations();
  console.log('migrations applied');
}
