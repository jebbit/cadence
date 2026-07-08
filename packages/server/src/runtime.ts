import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { eq } from 'drizzle-orm';
import { config } from './config.js';
import { getDb, initDb } from './db/client.js';
import { runMigrations } from './db/migrate.js';
import { users } from './db/schema.js';
import { newId } from './domain/ids.js';
import type { ToolContext } from './tools/registry.js';

const SINGLE_USER_NAME = 'me';

function bootstrapUser(): string {
  const db = getDb();
  const existing = db.select().from(users).where(eq(users.name, SINGLE_USER_NAME)).get();

  if (existing) return existing.id;

  const id = newId();

  db.insert(users).values({ id, name: SINGLE_USER_NAME, timezone: config.tz }).run();

  return id;
}

/** Opens the production database and returns the single-user tool context. */
export function initRuntime(): ToolContext {
  mkdirSync(dirname(config.dbPath), { recursive: true });
  runMigrations(config.dbPath);
  initDb(config.dbPath);

  return { tz: config.tz, userId: bootstrapUser() };
}
