import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { wrap, toolRegistrars, type ToolContext } from './registry.js';

const InputSchema = z.object({
  query: z.string().optional(),
  status: z
    .enum(['planned', 'in_progress', 'done', 'dropped', 'carried'])
    .optional(),
  source: z
    .enum(['user', 'jira', 'slack', 'github', 'agent-suggested'])
    .optional(),
  category: z.string().optional(),
  carried_at_least: z.number().optional(),
});

type Input = z.infer<typeof InputSchema>;

export function handleSearchTasks(_ctx: ToolContext, _input: Input) {
  // TODO(builder): implement against the spec at
  //   docs/superpowers/specs/2026-05-14-cadence-daily-planner-design.md §3.4
  // - All filters are optional and AND-combined
  // - query: substring match against tasks.text (case-insensitive)
  // - status, source, category: exact match
  // - carried_at_least: tasks where carry_count >= value
  // - Return matching Task[]
  throw new Error('not implemented: cadence_search_tasks');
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
