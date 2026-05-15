import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { wrap, toolRegistrars, type ToolContext } from './registry.js';

const InputSchema = z.object({
  task_id: z.string(),
  reason: z.string(),
});

type Input = z.infer<typeof InputSchema>;

export function handleCarryOver(_ctx: ToolContext, _input: Input) {
  // TODO(builder): implement against the spec at
  //   docs/superpowers/specs/2026-05-14-cadence-daily-planner-design.md §3.3
  // - Fetch task by task_id; throw if not found
  // - ensureDay() for tomorrow's date; update task.day_id to tomorrow's day id
  // - Set status='carried', increment carry_count
  // - appendCarryReason() with { date: today, reason } and save to carry_reasons
  // - Emit a 'carry' signal via recordSignal() with { reason }
  // - If carry_count >= 3 also emit a 'procrastination' signal
  // - Return the updated Task row
  throw new Error('not implemented: cadence_carry_over');
}

export const register = (server: McpServer, ctx: ToolContext): void => {
  server.registerTool(
    'cadence_carry_over',
    {
      description:
        'Moves a task to tomorrow. Increments carry_count and records the reason as a signal. Reason is required — it is the most valuable signal the system collects.',
      inputSchema: InputSchema,
    },
    async (input) => wrap(handleCarryOver(ctx, input)),
  );
};

toolRegistrars.push(register);
