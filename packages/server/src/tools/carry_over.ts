import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { wrap, toolRegistrars, type ToolContext } from './registry.js';
import { ensureDay } from '../domain/days.js';
import { carryToDay } from '../domain/tasks.js';
import { daysAgo, todayInTz } from '../domain/time.js';

const InputSchema = z.object({
  task_id: z.string(),
  reason: z.string(),
});

type Input = z.infer<typeof InputSchema>;

/**
 * Shared carry logic — used by both carry_over and confirm_carried.
 * `signalExtra` is folded into the emitted 'carry' signal so confirm_carried
 * can mark itself as `triggered_by: 'forgotten_check_off_prompt'`.
 */
export function applyCarry(
  ctx: ToolContext,
  taskId: string,
  reason: string,
  signalExtra: Record<string, unknown> = {},
) {
  const today = todayInTz(ctx.tz);
  const tomorrow = daysAgo(today, -1);
  const tomorrowDay = ensureDay(ctx.userId, tomorrow);

  return carryToDay(ctx, taskId, tomorrowDay.id, today, reason, signalExtra);
}

export function handleCarryOver(ctx: ToolContext, input: Input) {
  return applyCarry(ctx, input.task_id, input.reason);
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
