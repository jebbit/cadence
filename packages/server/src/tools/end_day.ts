import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { wrap, toolRegistrars, type ToolContext } from './registry.js';

const InputSchema = z.object({
  notes: z.string().optional(),
});

type Input = z.infer<typeof InputSchema>;

export function handleEndDay(_ctx: ToolContext, _input: Input) {
  // TODO(builder): implement against the spec at
  //   docs/superpowers/specs/2026-05-14-cadence-daily-planner-design.md §3.1
  // Key behaviors:
  // - Set days.ended_at = nowIso(), days.reflection_notes = notes
  // - completed: tasks for today with status='done'
  // - incomplete: tasks for today with status='planned' or 'in_progress'
  // - new_patterns_recorded: call patterns/extract.ts with today's data,
  //   write results via record_pattern logic, return the written patterns
  //   (this is the main open work — extract.ts is a stub until builder implements it)
  throw new Error('not implemented: cadence_end_day');
}

export const register = (server: McpServer, ctx: ToolContext): void => {
  server.registerTool(
    'cadence_end_day',
    {
      description:
        "Closes today's day record, stores reflection notes, and runs the pattern extractor to produce new user_patterns from today's signals.",
      inputSchema: InputSchema,
    },
    async (input) => wrap(handleEndDay(ctx, input)),
  );
};

toolRegistrars.push(register);
