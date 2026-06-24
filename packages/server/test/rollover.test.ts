import { describe, expect, it, beforeEach } from 'vitest';
import { eq } from 'drizzle-orm';

import { makeTestEnv, type TestEnv } from './helpers.js';
import { reconcileRollover } from '../src/domain/rollover.js';
import { ensureDay } from '../src/domain/days.js';
import { tasksForDay } from '../src/domain/tasks.js';
import { days, tasks } from '../src/db/schema.js';
import { newId } from '../src/domain/ids.js';

let env: TestEnv;

beforeEach(() => {
  env = makeTestEnv('UTC');
});

// Helper: make a started-but-not-ended day on an explicit past date with one planned task.
function seedOpenDay(date: string, taskText: string) {
  const day = ensureDay(env.userId, date);
  env.db.update(days).set({ startedAt: '2020-01-01T00:00:00.000Z' }).where(eq(days.id, day.id)).run();

  const taskId = newId();
  env.db.insert(tasks).values({
    id: taskId,
    userId: env.userId,
    dayId: day.id,
    originDayId: day.id,
    source: 'user',
    text: taskText,
    status: 'planned',
  }).run();

  return { dayId: day.id, taskId };
}

describe('reconcileRollover', () => {
  it('is a no-op when the only open day is today', () => {
    const today = '2026-06-24';
    const day = ensureDay(env.userId, today);
    env.db.update(days).set({ startedAt: '2026-06-24T08:00:00.000Z' }).where(eq(days.id, day.id)).run();

    const res = reconcileRollover(env, today);

    expect(res.rolled).toBe(false);
    expect(res.closedDays).toEqual([]);
    expect(res.autoCarried).toEqual([]);
  });

  it('closes a stale open day and carries its planned tasks to today', () => {
    const { dayId: staleId, taskId } = seedOpenDay('2026-06-23', 'Carry me');

    const res = reconcileRollover(env, '2026-06-24');

    expect(res.rolled).toBe(true);
    expect(res.closedDays).toEqual(['2026-06-23']);

    const staleDay = env.db.select().from(days).where(eq(days.id, staleId)).get();
    expect(staleDay!.endedAt).toBeTruthy();

    const todayDay = ensureDay(env.userId, '2026-06-24');
    const carried = tasksForDay(todayDay.id);
    expect(carried).toHaveLength(1);
    expect(carried[0]!.id).toBe(taskId);
    expect(carried[0]!.carryCount).toBe(1);
    expect(carried[0]!.carryReasons).toContain('auto-carried at day rollover');
  });

  it('closes multiple stale days in chronological order', () => {
    seedOpenDay('2026-06-22', 'Old');
    seedOpenDay('2026-06-23', 'Newer');

    const res = reconcileRollover(env, '2026-06-24');

    expect(res.closedDays).toEqual(['2026-06-22', '2026-06-23']);

    const todayDay = ensureDay(env.userId, '2026-06-24');
    expect(tasksForDay(todayDay.id)).toHaveLength(2);
  });

  it('ignores prior days that were never started (forgotten-check-off path)', () => {
    const day = ensureDay(env.userId, '2026-06-23'); // startedAt stays null
    const taskId = newId();
    env.db.insert(tasks).values({
      id: taskId, userId: env.userId, dayId: day.id, originDayId: day.id,
      source: 'user', text: 'Never opened', status: 'planned',
    }).run();

    const res = reconcileRollover(env, '2026-06-24');

    expect(res.rolled).toBe(false);
    const stillThere = tasksForDay(day.id);
    expect(stillThere).toHaveLength(1);
    expect(stillThere[0]!.carryCount).toBe(0);
  });

  it('opens today even when there are no stale days to roll over', () => {
    const today = '2026-06-24';
    // no day rows pre-seeded — today does not exist yet

    const res = reconcileRollover(env, today);

    expect(res.rolled).toBe(false);

    const todayDay = env.db.select().from(days).where(eq(days.userId, env.userId)).get();
    expect(todayDay).toBeTruthy();
    expect(todayDay!.startedAt).not.toBeNull();
  });

  it('is idempotent when called twice for the same today', () => {
    seedOpenDay('2026-06-23', 'Carry me');

    reconcileRollover(env, '2026-06-24');
    const second = reconcileRollover(env, '2026-06-24');

    expect(second.rolled).toBe(false);
    const todayDay = ensureDay(env.userId, '2026-06-24');
    expect(tasksForDay(todayDay.id)).toHaveLength(1); // not duplicated
  });
});
