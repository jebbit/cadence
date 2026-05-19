import { z } from 'zod';
import { and, eq, gte, like, type SQL } from 'drizzle-orm';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { wrap, toolRegistrars, type ToolContext } from './registry.js';
import { getDb } from '../db/client.js';
import { tasks } from '../db/schema.js';

const InputSchema = z.object({
  query: z.string().optional(),
  status: z.enum(['planned', 'in_progress', 'done', 'dropped', 'carried']).optional(),
  source: z.enum(['user', 'jira', 'slack', 'github', 'agent-suggested']).optional(),
  category: z.string().optional(),
  carried_at_least: z.number().optional(),
});

type Input = z.infer<typeof InputSchema>;

export function handleSearchTasks(ctx: ToolContext, input: Input) {
  const filters: SQL[] = [eq(tasks.userId, ctx.userId)];

  if (input.query) filters.push(like(tasks.text, `%${input.query}%`));
  if (input.status) filters.push(eq(tasks.status, input.status));
  if (input.source) filters.push(eq(tasks.source, input.source));
  if (input.category) filters.push(eq(tasks.category, input.category));
  if (input.carried_at_least !== undefined) {
    filters.push(gte(tasks.carryCount, input.carried_at_least));
  }

  return getDb().select().from(tasks).where(and(...filters)).all();
}

export const register = (server: McpServer, ctx: ToolContext): void => {
  server.registerTool(
    'cadence_search_tasks',
    {
      description:
        'Searches tasks across all days with optional filters: text query, status, source, category, and minimum carry count. All filters are AND-combined.',
      inputSchema: InputSchema,
    },
    async (input) => wrap(handleSearchTasks(ctx, input)),
  );
};

toolRegistrars.push(register);
