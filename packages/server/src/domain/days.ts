import { and, eq } from 'drizzle-orm';
import { getDb } from '../db/client.js';
import { days } from '../db/schema.js';
import { newId } from './ids.js';

export type Day = typeof days.$inferSelect;

/** Find the day row for {userId, date}, or create one and return it. */
export function ensureDay(userId: string, date: string): Day {
  const existing = getDayByDate(userId, date);

  if (existing) return existing;

  const id = newId();
  getDb().insert(days).values({ id, userId, date }).run();

  const created = getDayByDate(userId, date);

  if (!created) throw new Error(`failed to create day row for ${date}`);

  return created;
}

/** Find an existing day row by date; returns undefined if not present. */
export function getDayByDate(userId: string, date: string): Day | undefined {
  return getDb()
    .select()
    .from(days)
    .where(and(eq(days.userId, userId), eq(days.date, date)))
    .get();
}
