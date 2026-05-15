import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CadenceDb } from '../db/client.js';

export type ToolContext = {
  db: CadenceDb;
  tz: string;
  userId: string;
};

export type ToolRegistrar = (server: McpServer, ctx: ToolContext) => void;

/**
 * Wraps an arbitrary JSON payload in the MCP content envelope.
 * Every tool handler returns its result through this helper.
 */
export function wrap(payload: unknown) {
  return {
    content: [{ type: 'text' as const, text: JSON.stringify(payload, null, 2) }],
  };
}

/**
 * Each tool file in this directory pushes its `register` function onto this array
 * via a top-level `toolRegistrars.push(register)` call. The bootstrap in
 * `src/index.ts` then invokes every registrar at startup.
 *
 * Builder: as you implement each tool, add an `import './tool_name';` line at
 * the bottom of this file so its side-effect registration runs.
 */
export const toolRegistrars: ToolRegistrar[] = [];

export function registerAllTools(server: McpServer, ctx: ToolContext): void {
  for (const register of toolRegistrars) register(server, ctx);
}

// Tool imports go below this line. Builder adds them as each tool is implemented:
//   import './get_today';
//   import './add_task';
//   ...etc
