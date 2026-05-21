import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

import { setDb, type CadenceDb } from '../src/db/client.js';
import * as schema from '../src/db/schema.js';
import { newId } from '../src/domain/ids.js';
import { users } from '../src/db/schema.js';

const here = dirname(fileURLToPath(import.meta.url));
const migrationsFolder = resolve(here, '..', 'src', 'db', 'migrations');

export type TestEnv = {
  db: CadenceDb;
  userId: string;
  tz: string;
};

/**
 * Ensures external integrations report `configured: false` during tests
 * so we never hit the real Jira API or `gh` binary. Each call wipes the
 * Jira env vars; the `gh` CLI check still runs in subprocess but its
 * absence (or presence) doesn't matter — tests assert on the items list,
 * which is empty in the unconfigured case.
 */
function neutralizeExternalSources(): void {
  delete process.env.CADENCE_JIRA_BASE_URL;
  delete process.env.CADENCE_JIRA_EMAIL;
  delete process.env.CADENCE_JIRA_TOKEN;
  // Force the GitHub check to fail fast — PATH override would also work,
  // but blanking it avoids touching other tests in the same process.
  process.env.CADENCE_DISABLE_GH = '1';
}

export function makeTestEnv(tz = 'UTC'): TestEnv {
  neutralizeExternalSources();

  const sqlite = new Database(':memory:');
  sqlite.pragma('foreign_keys = ON');

  const db = drizzle(sqlite, { schema });
  migrate(db, { migrationsFolder });

  setDb(db);

  const userId = newId();
  db.insert(users).values({ id: userId, name: 'me', timezone: tz }).run();

  return { db, userId, tz };
}
