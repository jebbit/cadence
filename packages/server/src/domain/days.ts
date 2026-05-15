import type { CadenceDb } from '../db/client.js';
import type { days } from '../db/schema.js';

/**
 * Day-level helpers — find or create a day row for a given user + date,
 * look up a day by date, etc.
 *
 * TODO(builder): implement these against the `days` table in schema.ts.
 * Most are one-shot queries; `ensureDay` should be idempotent (return the
 * existing row if one exists for that user+date).
 */

export type Day = typeof days.$inferSelect;

/** Find the day row for {userId, date}, or create one and return it. */
export function ensureDay(_db: CadenceDb, _userId: string, _date: string): Day {
  throw new Error('not implemented: ensureDay');
}

/** Find an existing day row by date; returns undefined if not present. */
export function getDayByDate(
  _db: CadenceDb,
  _userId: string,
  _date: string,
): Day | undefined {
  throw new Error('not implemented: getDayByDate');
}
