import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { wrap, toolRegistrars, type ToolContext } from './registry.js';

// TODO(builder): define ApiPattern properly when implementing; shape is:
// {
//   id: string;
//   userId: string;
//   patternKey: string;
//   patternKind: 'velocity' | 'estimate_bias' | 'procrastination' | 'energy';
//   sampleSize: number;
//   observation: string;
//   confidence: number;
//   computedAt: string;
//   supersededAt: string | null;
// }
// Map from the user_patterns Drizzle row in the return value.

const InputSchema = z.object({
  pattern_key: z.string(),
  pattern_kind: z.enum(['velocity', 'estimate_bias', 'procrastination', 'energy']),
  observation: z.string(),
  confidence: z.number().min(0).max(1),
  sample_size: z.number().int().positive(),
  supersedes_id: z.string().optional(),
});

type Input = z.infer<typeof InputSchema>;

export function handleRecordPattern(_ctx: ToolContext, _input: Input) {
  // TODO(builder): implement against the spec at
  //   docs/superpowers/specs/2026-05-14-cadence-daily-planner-design.md §3.6
  // - newId() for pattern id
  // - Insert row into user_patterns table with computedAt=nowIso()
  // - If supersedes_id is provided, set user_patterns.superseded_at=nowIso() on that row
  // - Return the newly created pattern row
  throw new Error('not implemented: cadence_record_pattern');
}

export const register = (server: McpServer, ctx: ToolContext): void => {
  server.registerTool(
    'cadence_record_pattern',
    {
      description:
        "Writes a new user pattern observation to the user_patterns table. The agent calls this after analyzing velocity data or at end_day. If supersedes_id is provided, the older pattern is marked superseded. Returns the created pattern.",
      inputSchema: InputSchema,
    },
    async (input) => wrap(handleRecordPattern(ctx, input)),
  );
};

toolRegistrars.push(register);
