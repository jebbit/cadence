import { and, asc, eq, isNotNull, isNull, lt } from 'drizzle-orm';
import { getDb } from '../db/client.js';
import { days } from '../db/schema.js';
import type { ToolContext } from '../tools/registry.js';
import { ensureDay } from './days.js';
import { carryToDay, tasksForDay, type Task } from './tasks.js';
import { closeDay } from '../tools/end_day.js';
import { nowIso, todayInTz } from './time.js';

const AUTO_CARRY_REASON = 'auto-carried at day rollover';

export type RolloverResult = {
  rolled: boolean;
  closedDays: string[];
  autoCarried: Task[];
};

/**
 * Lazy day rollover. Closes any started-but-not-ended day whose date is before
 * `today`, carries its still-open tasks forward to today, and opens today.
 * A no-op when the only open day is today, so it is cheap to call on every
 * lifecycle tool. `today` defaults to the user's tz "today" but is injectable
 * for testing.
 */
export function reconcileRollover(ctx: ToolContext, today = todayInTz(ctx.tz)): RolloverResult {
  const db = getDb();

  const staleDays = db
    .select()
    .from(days)
    .where(and(eq(days.userId, ctx.userId), isNotNull(days.startedAt), isNull(days.endedAt), lt(days.date, today)))
    .orderBy(asc(days.date))
    .all();

  if (staleDays.length === 0) {
    const todayDay = ensureDay(ctx.userId, today);

    if (todayDay.startedAt === null) {
      db.update(days).set({ startedAt: nowIso() }).where(eq(days.id, todayDay.id)).run();
    }

    return { rolled: false, closedDays: [], autoCarried: [] };
  }

  const todayDay = ensureDay(ctx.userId, today);
  const closedDays: string[] = [];
  const autoCarriedIds: string[] = [];

  staleDays.forEach((stale) => {
    const open = tasksForDay(stale.id).filter(
      (t) => t.status === 'planned' || t.status === 'in_progress',
    );

    open.forEach((t) => {
      carryToDay(ctx, t.id, todayDay.id, today, AUTO_CARRY_REASON, { auto: true });
      autoCarriedIds.push(t.id);
    });

    closeDay(ctx, stale.id, null);
    closedDays.push(stale.date);
  });

  if (todayDay.startedAt === null) {
    db.update(days).set({ startedAt: nowIso() }).where(eq(days.id, todayDay.id)).run();
  }

  const autoCarried = tasksForDay(todayDay.id).filter((t) => autoCarriedIds.includes(t.id));

  return { rolled: true, closedDays, autoCarried };
}
