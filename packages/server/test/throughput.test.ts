import { describe, expect, it, beforeEach } from 'vitest';

import { makeTestEnv, type TestEnv } from './helpers.js';
import { medianDailyThroughput } from '../src/domain/throughput.js';
import { extractPatterns } from '../src/patterns/extract.js';
import { tasks } from '../src/db/schema.js';
import { ensureDay } from '../src/domain/days.js';
import { newId } from '../src/domain/ids.js';
import { daysAgo, todayInTz } from '../src/domain/time.js';

let env: TestEnv;

beforeEach(() => {
  env = makeTestEnv('UTC');
});

function seedDay(offset: number, done: number, open: number): void {
  const date = daysAgo(todayInTz(env.tz), offset);
  const day = ensureDay(env.userId, date);

  const rows = [
    ...Array.from({ length: done }, () => 'done'),
    ...Array.from({ length: open }, () => 'planned'),
  ].map((status, i) => ({
    id: newId(),
    userId: env.userId,
    dayId: day.id,
    originDayId: day.id,
    source: 'user',
    text: `t${offset}-${i}`,
    status,
  }));

  env.db.insert(tasks).values(rows).run();
}

describe('medianDailyThroughput', () => {
  it('returns null with fewer than 5 active days', () => {
    seedDay(1, 3, 0);
    seedDay(2, 2, 1);

    expect(medianDailyThroughput(env)).toBeNull();
  });

  it('computes the median done/day over active days, excluding today', () => {
    [1, 2, 3, 4, 5].forEach((offset) => seedDay(offset, offset === 3 ? 10 : 4, 1));
    seedDay(0, 0, 9); // today — must not count

    const result = medianDailyThroughput(env);

    expect(result).toEqual({ median: 4, activeDays: 5 });
  });

  it('averages the two middle values for an even number of active days', () => {
    const doneCounts = [2, 2, 4, 6, 6, 6];

    doneCounts.forEach((done, i) => seedDay(i + 1, done, 1));

    const result = medianDailyThroughput(env);

    // sorted middle pair is 4 and 6 → mean 5
    expect(result).toEqual({ median: 5, activeDays: 6 });
  });
});

describe('extractPatterns throughput heuristic', () => {
  it('includes a daily:throughput pattern once there are 5 active days', () => {
    [1, 2, 3, 4, 5].forEach((offset) => seedDay(offset, 4, 1));

    const today = todayInTz(env.tz);
    const day = ensureDay(env.userId, today);

    const patterns = extractPatterns({
      userId: env.userId,
      tz: env.tz,
      dayId: day.id,
      existingPatterns: [],
    });

    const throughputPattern = patterns.find((p) => p.pattern_key === 'daily:throughput');

    expect(throughputPattern).toBeDefined();
    expect(throughputPattern?.pattern_kind).toBe('velocity');
    expect(throughputPattern?.sample_size).toBe(5);
  });
});
