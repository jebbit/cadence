import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { eq } from 'drizzle-orm';
import { config } from './config.js';
import { openDb } from './db/client.js';
import { runMigrations } from './db/migrate.js';
import { users } from './db/schema.js';
import { registerAllTools } from './tools/index.js';

const SINGLE_USER_NAME = 'me';

/**
 * Ensures a single 'me' user row exists; returns its id. The scaffold is
 * single-user — the column exists so multi-user is a clean future change.
 *
 * Builder: replace the hard-coded id below with a ULID once you wire up
 * `domain/ids.ts`. For now, a fixed id keeps the server bootable without
 * any other dependencies.
 */
async function bootstrapUser(): Promise<string> {
  const db = openDb(config.dbPath);
  const existing = await db.select().from(users).where(eq(users.name, SINGLE_USER_NAME)).get();
  if (existing) return existing.id;
  const id = '01CADENCE0BOOTSTRAP0USER000';
  await db.insert(users).values({ id, name: SINGLE_USER_NAME, timezone: config.tz });
  return id;
}

async function main() {
  mkdirSync(dirname(config.dbPath), { recursive: true });
  runMigrations(config.dbPath);

  const userId = await bootstrapUser();
  const db = openDb(config.dbPath);

  const server = new McpServer(
    { name: 'cadence', version: '0.1.0' },
    {
      instructions:
        "Cadence tracks the user's daily plan, completions, and learned work patterns. " +
        'Always call cadence_get_today before cadence_start_day on the first interaction of a session. ' +
        'Never call cadence_start_day more than once per local day.',
    },
  );

  registerAllTools(server, { db, tz: config.tz, userId });

  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error(`cadence-server running on stdio (db=${config.dbPath}, tz=${config.tz})`);
}

main().catch((err) => {
  console.error('cadence-server failed to start:', err);
  process.exit(1);
});
