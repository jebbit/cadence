import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CadenceDb } from '../db/client.js';

export type ToolContext = {
  db: CadenceDb;
  tz: string;
  userId: string;
};

export type ToolRegistrar = (server: McpServer, ctx: ToolContext) => void;

/**
 * Each tool file pushes its `register` function onto this array at module load.
 * Kept in a separate file to avoid circular-import TDZ issues — tool files
 * import from here, not from index.ts.
 */
export const toolRegistrars: ToolRegistrar[] = [];

/**
 * Wraps an arbitrary JSON payload in the MCP content envelope.
 * Every tool handler returns its result through this helper.
 */
export function wrap(payload: unknown) {
  return {
    content: [{ type: 'text' as const, text: JSON.stringify(payload, null, 2) }],
  };
}
