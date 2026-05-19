import { DateTime } from 'luxon';

/** Returns YYYY-MM-DD for "today" in the given IANA timezone. */
export function todayInTz(tz: string): string {
  const dt = DateTime.now().setZone(tz);

  if (!dt.isValid) throw new Error(`invalid timezone: ${tz}`);

  return dt.toFormat('yyyy-LL-dd');
}

/** Returns YYYY-MM-DD for the date `days` before `refDate`. Pure date math, no tz. */
export function daysAgo(refDate: string, days: number): string {
  const dt = DateTime.fromISO(refDate, { zone: 'utc' });

  if (!dt.isValid) throw new Error(`invalid date: ${refDate}`);

  return dt.minus({ days }).toFormat('yyyy-LL-dd');
}

/** Validates and normalizes a YYYY-MM-DD string. Throws on malformed input. */
export function parseISODate(s: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) {
    throw new Error(`invalid YYYY-MM-DD: ${s}`);
  }

  const dt = DateTime.fromISO(s, { zone: 'utc' });

  if (!dt.isValid) throw new Error(`invalid YYYY-MM-DD: ${s}`);

  return dt.toFormat('yyyy-LL-dd');
}

/** Returns the current time as an ISO 8601 string in UTC. */
export function nowIso(): string {
  return DateTime.utc().toISO()!;
}

/** Returns the absolute hour difference between two ISO 8601 strings. */
export function hoursBetween(aIso: string, bIso: string): number {
  const a = DateTime.fromISO(aIso);
  const b = DateTime.fromISO(bIso);

  if (!a.isValid || !b.isValid) throw new Error('invalid ISO timestamp');

  return Math.abs(b.diff(a, 'hours').hours);
}
