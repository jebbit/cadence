import { describe, expect, it, beforeEach } from 'vitest';
import { eq } from 'drizzle-orm';

import { makeTestEnv, type TestEnv } from './helpers.js';
import { handleStartDay } from '../src/tools/start_day.js';
import { handleAddTask } from '../src/tools/add_task.js';
import { handleCarryOver } from '../src/tools/carry_over.js';
import { handleEndDay } from '../src/tools/end_day.js';
import { days, tasks, forgottenSuppression } from '../src/db/schema.js';
import { ensureDay } from '../src/domain/days.js';
import { daysAgo, todayInTz } from '../src/domain/time.js';
import { newId } from '../src/domain/ids.js';

let env: TestEnv;

beforeEach(() => {
  env = makeTestEnv('UTC');
});

describe('start_day idempotency (§3.8)', () => {
  it('does not duplicate the day row or reset started_at', async () => {
    const a = await handleStartDay(env, {});
    const b = await handleStartDay(env, {});

    expect(a.date).toBe(b.date);

    const rows = env.db
      .select()
      .from(days)
      .where(eq(days.userId, env.userId))
      .all();

    expect(rows).toHaveLength(1);
    expect(rows[0]!.startedAt).not.toBeNull();
    expect(a.auto_completed).toEqual([]);
  });
});

describe('forgotten_check_offs (§3.2 + §3.8 suppression)', () => {
  it('surfaces a stale planned task from a prior day on first start_day', async () => {
    const today = todayInTz(env.tz);
    const yesterday = daysAgo(today, 1);
    const yDay = ensureDay(env.userId, yesterday);

    env.db
      .insert(tasks)
      .values({
        id: newId(),
        userId: env.userId,
        dayId: yDay.id,
        originDayId: yDay.id,
        source: 'user',
        text: 'left planned',
        status: 'planned',
        carryCount: 0,
      })
      .run();

    const first = await handleStartDay(env, {});
    expect(first.forgotten_check_offs).toHaveLength(1);

    // Second call within the 6-hour window must suppress it.
    const second = await handleStartDay(env, {});
    expect(second.forgotten_check_offs).toHaveLength(0);

    // Suppression row should exist.
    const supp = env.db.select().from(forgottenSuppression).all();
    expect(supp).toHaveLength(1);
  });

  it('classifies tasks with a recent carry reason as carried_over, not forgotten', async () => {
    const today = todayInTz(env.tz);

    const t = handleAddTask(env, { text: 'will-carry' });
    handleCarryOver(env, { task_id: t!.id, reason: 'no time' });

    const tomorrow = daysAgo(today, -1);
    const result = await handleStartDay(env, { date: tomorrow });

    expect(result.carried_over).toHaveLength(1);
    expect(result.forgotten_check_offs).toHaveLength(0);
  });
});

describe('unconfigured_sources', () => {
  it('reports github + jira as unconfigured when no env vars / gh are set', async () => {
    const result = await handleStartDay(env, {});

    const sources = result.unconfigured_sources.map((s) => s.source).sort();
    expect(sources).toEqual(['github', 'jira']);

    const jira = result.unconfigured_sources.find((s) => s.source === 'jira');
    expect(jira?.missing.length).toBeGreaterThan(0);
    expect(jira?.missing[0]).toMatch(/CADENCE_JIRA_BASE_URL/);

    expect(result.external_suggestions).toHaveLength(0);
  });
});

describe('end_day', () => {
  it('marks the day ended and returns bucketed results', async () => {
    await handleStartDay(env, {});
    const t = handleAddTask(env, { text: 'task' });
    const result = handleEndDay(env, { notes: 'good day' });

    expect(result.incomplete).toHaveLength(1);
    expect(result.incomplete[0]!.id).toBe(t!.id);

    const dayRow = env.db.select().from(days).where(eq(days.id, t!.dayId)).get();
    expect(dayRow?.endedAt).not.toBeNull();
    expect(dayRow?.reflectionNotes).toBe('good day');
  });
});
