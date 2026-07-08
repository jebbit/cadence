import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { config } from './config.js';
import { initRuntime } from './runtime.js';
import { registerAllTools } from './tools/index.js';

export async function runServer(): Promise<void> {
  const ctx = initRuntime();

  const server = new McpServer(
    { name: 'cadence', version: '0.1.0' },
    {
      instructions:
        "Cadence tracks the user's daily plan, completions, and learned work patterns. " +
        'Always call cadence_get_today before cadence_start_day on the first interaction of a session. ' +
        'Never call cadence_start_day more than once per local day.',
    },
  );

  registerAllTools(server, ctx);

  const transport = new StdioServerTransport();
  await server.connect(transport);

  console.error(`cadence-mcp running on stdio (db=${config.dbPath}, tz=${config.tz})`);
}
