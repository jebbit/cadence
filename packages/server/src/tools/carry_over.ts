import { z } from 'zod';
import { eq } from 'drizzle-orm';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { wrap, toolRegistrars, type ToolContext } from './registry.js';
import { getDb } from '../db/client.js';
import { tasks } from '../db/schema.js';
import { ensureDay } from '../domain/days.js';
import { recordSignal } from '../domain/signals.js';
import { appendCarryReason, getTaskById } from '../domain/tasks.js';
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
  const existing = getTaskById(taskId);

  if (!existing) throw new Error(`task not found: ${taskId}`);

  const today = todayInTz(ctx.tz);
  const tomorrow = daysAgo(today, -1);
  const tomorrowDay = ensureDay(ctx.userId, tomorrow);
  const nextCarryCount = existing.carryCount + 1;
  const nextCarryReasons = appendCarryReason(existing.carryReasons, { date: today, reason });

  // Keep status='planned': the task is still to-do, just anchored to a future day.
  // `carry_count` and `carry_reasons` are the durable record of the deferral.
  getDb()
    .update(tasks)
    .set({
      dayId: tomorrowDay.id,
      status: 'planned',
      carryCount: nextCarryCount,
      carryReasons: nextCarryReasons,
    })
    .where(eq(tasks.id, taskId))
    .run();

  recordSignal(taskId, 'carry', { reason, ...signalExtra });

  if (nextCarryCount >= 3) {
    recordSignal(taskId, 'procrastination', {
      carry_count: nextCarryCount,
      observation: `carried ${nextCarryCount} times`,
    });
  }

  return getTaskById(taskId);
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
