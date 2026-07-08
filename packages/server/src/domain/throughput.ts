import { and, eq, gte, lt, ne } from 'drizzle-orm';
import { getDb } from '../db/client.js';
import { days, tasks } from '../db/schema.js';
import type { ToolContext } from '../tools/registry.js';
import { daysAgo, todayInTz } from './time.js';

const MIN_ACTIVE_DAYS = 5;

/**
 * Median tasks completed per "active day" (a day with at least one
 * non-suggested task) over the trailing window, excluding today so an
 * empty morning doesn't drag the number down. Null until there are
 * MIN_ACTIVE_DAYS of history — better no number than a wrong one.
 */
export function medianDailyThroughput(
  ctx: ToolContext,
  windowDays = 14,
): { median: number; activeDays: number } | null {
  const today = todayInTz(ctx.tz);
  const since = daysAgo(today, windowDays);

  const rows = getDb()
    .select({ status: tasks.status, date: days.date })
    .from(tasks)
    .innerJoin(days, eq(tasks.dayId, days.id))
    .where(
      and(
        eq(tasks.userId, ctx.userId),
        gte(days.date, since),
        lt(days.date, today),
        ne(tasks.status, 'suggested'),
      ),
    )
    .all();

  const byDate = rows.reduce((acc, r) => {
    const bucket = acc.get(r.date) ?? [];

    bucket.push(r.status);
    acc.set(r.date, bucket);

    return acc;
  }, new Map<string, string[]>());

  if (byDate.size < MIN_ACTIVE_DAYS) return null;

  const counts = Array.from(byDate.values())
    .map((statuses) => statuses.filter((s) => s === 'done').length)
    .sort((a, b) => a - b);

  const mid = Math.floor(counts.length / 2);
  const median =
    counts.length % 2 === 1 ? counts[mid]! : (counts[mid - 1]! + counts[mid]!) / 2;

  return { median, activeDays: byDate.size };
}
