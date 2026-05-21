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
 * so we never hit the real Jira API or `gh` binary. Wipes Jira env vars
 * AND points $CADENCE_CONFIG_PATH at a non-existent file so the developer's
 * real ~/.cadence/config.json doesn't leak into the test process.
 */
function neutralizeExternalSources(): void {
  delete process.env.CADENCE_JIRA_BASE_URL;
  delete process.env.CADENCE_JIRA_EMAIL;
  delete process.env.CADENCE_JIRA_TOKEN;
  process.env.CADENCE_CONFIG_PATH = '/nonexistent/cadence-test-config.json';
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
