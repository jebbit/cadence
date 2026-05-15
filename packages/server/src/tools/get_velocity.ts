import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { wrap, toolRegistrars, type ToolContext } from './registry.js';

const InputSchema = z.object({
  window_days: z.number().optional(), // default 14
  group_by: z.enum(['category', 'source', 'size']).nullable().optional(),
});

type Input = z.infer<typeof InputSchema>;

export function handleGetVelocity(_ctx: ToolContext, _input: Input) {
  // TODO(builder): implement against the spec at
  //   docs/superpowers/specs/2026-05-14-cadence-daily-planner-design.md §3.4
  // - window_days defaults to 14
  // - totals: aggregate counts of { planned, done, carried, dropped } over the window
  // - by_group (optional): if group_by is set, break totals down by
  //   category / source / size — returns Record<string, { planned, done, carried }>
  // - patterns: currently-valid patterns (superseded_at IS NULL) from user_patterns
  throw new Error('not implemented: cadence_get_velocity');
}

export const register = (server: McpServer, ctx: ToolContext): void => {
  server.registerTool(
    'cadence_get_velocity',
    {
      description:
        'Returns task completion totals over a rolling window (default 14 days), optionally broken down by category, source, or size. Also returns currently-valid user patterns for the agent to cite.',
      inputSchema: InputSchema,
    },
    async (input) => wrap(handleGetVelocity(ctx, input)),
  );
};

toolRegistrars.push(register);
