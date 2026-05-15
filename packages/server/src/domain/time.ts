/**
 * Timezone-aware date and time helpers.
 *
 * TODO(builder): implement using `luxon` (DateTime.now().setZone(tz), etc.).
 * Daily lifecycle code needs reliable YYYY-MM-DD strings in the user's local
 * timezone — use these helpers rather than reading `Date` directly.
 */

/** Returns YYYY-MM-DD for "today" in the given IANA timezone. */
export function todayInTz(_tz: string): string {
  throw new Error('not implemented: todayInTz');
}

/** Returns YYYY-MM-DD for the date `days` before `refDate` (UTC math). */
export function daysAgo(_refDate: string, _days: number): string {
  throw new Error('not implemented: daysAgo');
}

/** Validates and normalizes a YYYY-MM-DD string. Throws on malformed input. */
export function parseISODate(_s: string): string {
  throw new Error('not implemented: parseISODate');
}

/** Returns the current time as an ISO 8601 string in UTC. */
export function nowIso(): string {
  throw new Error('not implemented: nowIso');
}

/** Returns the absolute hour difference between two ISO 8601 strings. */
export function hoursBetween(_aIso: string, _bIso: string): number {
  throw new Error('not implemented: hoursBetween');
}
