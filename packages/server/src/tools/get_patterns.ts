import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { wrap, toolRegistrars, type ToolContext } from './registry.js';

const InputSchema = z.object({
  kind: z
    .enum(['velocity', 'estimate_bias', 'procrastination', 'energy'])
    .optional(),
  min_confidence: z.number().min(0).max(1).optional(),
  limit: z.number().int().positive().optional(),
});

type Input = z.infer<typeof InputSchema>;

export function handleGetPatterns(_ctx: ToolContext, _input: Input) {
  // TODO(builder): implement against the spec at
  //   docs/superpowers/specs/2026-05-14-cadence-daily-planner-design.md §3.6
  // - Query user_patterns where superseded_at IS NULL (active patterns only)
  // - Filter by kind if provided
  // - Filter by confidence >= min_confidence if provided
  // - Limit results to `limit` rows if provided (default: return all matching)
  // - Order by confidence DESC, then computed_at DESC
  // - Return Pattern[]
  throw new Error('not implemented: cadence_get_patterns');
}

export const register = (server: McpServer, ctx: ToolContext): void => {
  server.registerTool(
    'cadence_get_patterns',
    {
      description:
        'Returns currently active (not superseded) user patterns, optionally filtered by kind and minimum confidence. Used by the agent when planning, analyzing velocity, or giving advice.',
      inputSchema: InputSchema,
    },
    async (input) => wrap(handleGetPatterns(ctx, input)),
  );
};

toolRegistrars.push(register);
