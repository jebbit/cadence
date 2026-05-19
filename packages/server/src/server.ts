import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { eq } from 'drizzle-orm';
import { config } from './config.js';
import { initDb, getDb } from './db/client.js';
import { runMigrations } from './db/migrate.js';
import { users } from './db/schema.js';
import { newId } from './domain/ids.js';
import { registerAllTools } from './tools/index.js';

const SINGLE_USER_NAME = 'me';

function bootstrapUser(): string {
  const db = getDb();
  const existing = db.select().from(users).where(eq(users.name, SINGLE_USER_NAME)).get();
  if (existing) return existing.id;

  const id = newId();
  db.insert(users).values({ id, name: SINGLE_USER_NAME, timezone: config.tz }).run();

  return id;
}

export async function runServer(): Promise<void> {
  mkdirSync(dirname(config.dbPath), { recursive: true });
  runMigrations(config.dbPath);
  initDb(config.dbPath);

  const userId = bootstrapUser();

  const server = new McpServer(
    { name: 'cadence', version: '0.1.0' },
    {
      instructions:
        "Cadence tracks the user's daily plan, completions, and learned work patterns. " +
        'Always call cadence_get_today before cadence_start_day on the first interaction of a session. ' +
        'Never call cadence_start_day more than once per local day.',
    },
  );

  registerAllTools(server, { tz: config.tz, userId });

  const transport = new StdioServerTransport();
  await server.connect(transport);

  console.error(`cadence-mcp running on stdio (db=${config.dbPath}, tz=${config.tz})`);
}
