import { eq, inArray } from 'drizzle-orm';
import { getDb } from '../db/client.js';
import { tasks } from '../db/schema.js';
import { recordSignal } from './signals.js';
import type { ToolContext } from '../tools/registry.js';

export type Task = typeof tasks.$inferSelect;
export type TaskStatus = 'planned' | 'in_progress' | 'done' | 'dropped' | 'carried' | 'suggested';
export type TaskSize = 'xs' | 's' | 'm' | 'l' | 'xl';

export function getTaskById(id: string): Task | undefined {
  return getDb().select().from(tasks).where(eq(tasks.id, id)).get();
}

export function tasksForDay(dayId: string): Task[] {
  return getDb().select().from(tasks).where(eq(tasks.dayId, dayId)).all();
}

export function tasksByIds(ids: string[]): Task[] {
  if (ids.length === 0) return [];

  return getDb().select().from(tasks).where(inArray(tasks.id, ids)).all();
}

/** Parses the JSON stored in `tasks.carry_reasons`. Returns [] on invalid JSON. */
export function parseCarryReasons(
  raw: string,
): Array<{ date: string; reason: string }> {
  if (!raw) return [];

  try {
    const v = JSON.parse(raw);

    if (Array.isArray(v)) return v as Array<{ date: string; reason: string }>;

    return [];
  } catch {
    return [];
  }
}

/** Appends an entry and returns the new JSON string. */
export function appendCarryReason(
  raw: string,
  entry: { date: string; reason: string },
): string {
  const arr = parseCarryReasons(raw);
  arr.push(entry);

  return JSON.stringify(arr);
}

/**
 * Moves a task to an explicit destination day, incrementing carry_count and
 * appending a carry reason dated `reasonDate`. Shared by manual carry_over
 * (dest = tomorrow) and lazy rollover (dest = today). `signalExtra` is folded
 * into the emitted 'carry' signal.
 */
export function carryToDay(
  _ctx: ToolContext,
  taskId: string,
  destDayId: string,
  reasonDate: string,
  reason: string,
  signalExtra: Record<string, unknown> = {},
): Task | undefined {
  const existing = getTaskById(taskId);

  if (!existing) throw new Error(`task not found: ${taskId}`);

  const nextCarryCount = existing.carryCount + 1;
  const nextCarryReasons = appendCarryReason(existing.carryReasons, { date: reasonDate, reason });

  getDb()
    .update(tasks)
    .set({
      dayId: destDayId,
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
