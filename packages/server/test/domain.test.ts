import { describe, expect, it } from 'vitest';

import { daysAgo, hoursBetween, parseISODate, todayInTz } from '../src/domain/time.js';
import { appendCarryReason, parseCarryReasons } from '../src/domain/tasks.js';
import { newId } from '../src/domain/ids.js';

describe('time helpers', () => {
  it('todayInTz returns YYYY-MM-DD format', () => {
    const today = todayInTz('UTC');

    expect(today).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('daysAgo shifts correctly and supports negative (future)', () => {
    expect(daysAgo('2026-05-19', 5)).toBe('2026-05-14');
    expect(daysAgo('2026-05-19', -1)).toBe('2026-05-20');
  });

  it('parseISODate rejects bad input', () => {
    expect(parseISODate('2026-05-19')).toBe('2026-05-19');
    expect(() => parseISODate('not-a-date')).toThrow();
    expect(() => parseISODate('2026/05/19')).toThrow();
  });

  it('hoursBetween computes absolute difference', () => {
    const a = '2026-05-19T10:00:00Z';
    const b = '2026-05-19T14:30:00Z';

    expect(hoursBetween(a, b)).toBeCloseTo(4.5);
    expect(hoursBetween(b, a)).toBeCloseTo(4.5);
  });
});

describe('carry reasons JSON helpers', () => {
  it('parseCarryReasons handles empty and malformed input', () => {
    expect(parseCarryReasons('')).toEqual([]);
    expect(parseCarryReasons('[]')).toEqual([]);
    expect(parseCarryReasons('{not-json')).toEqual([]);
  });

  it('appendCarryReason produces a JSON array', () => {
    const initial = appendCarryReason('[]', { date: '2026-05-18', reason: 'first' });
    const second = appendCarryReason(initial, { date: '2026-05-19', reason: 'second' });

    expect(parseCarryReasons(second)).toEqual([
      { date: '2026-05-18', reason: 'first' },
      { date: '2026-05-19', reason: 'second' },
    ]);
  });
});

describe('ids', () => {
  it('produces 26-char ULIDs', () => {
    expect(newId()).toHaveLength(26);
    expect(newId()).not.toBe(newId());
  });
});
