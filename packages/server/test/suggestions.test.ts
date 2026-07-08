import { describe, expect, it, beforeEach } from 'vitest';

import { makeTestEnv, type TestEnv } from './helpers.js';
import { handleStartDay, materializeSuggestions, type ExternalSuggestion } from '../src/tools/start_day.js';
import { handleAddTask } from '../src/tools/add_task.js';
import { handleCheckOff } from '../src/tools/check_off.js';
import { handleUpdateTask } from '../src/tools/update_task.js';
import { ensureDay } from '../src/domain/days.js';
import { daysAgo, todayInTz } from '../src/domain/time.js';

let env: TestEnv;

beforeEach(() => {
  env = makeTestEnv('UTC');
});

const jiraSuggestion = (key: string): ExternalSuggestion => ({
  source: 'jira',
  external_ref: key,
  text: `Fix ${key}`,
  meta: { key, title: `Fix ${key}`, priority: 'High', status: 'To Do' },
});

describe('materializeSuggestions', () => {
  it('inserts suggested tasks with source-derived category', async () => {
    const result = await handleStartDay(env, {});
    const day = ensureDay(env.userId, result.date);

    const created = materializeSuggestions(env, day.id, [jiraSuggestion('VWAM-1')]);

    expect(created).toHaveLength(1);
    expect(created[0]!.status).toBe('suggested');
    expect(created[0]!.category).toBe('code');
    expect(created[0]!.externalRef).toBe('VWAM-1');
  });

  it('does not duplicate: skips refs with a live task, re-points stale suggested rows', async () => {
    const today = todayInTz(env.tz);
    const yesterday = daysAgo(today, 1);
    const yDay = ensureDay(env.userId, yesterday);
    const tDay = ensureDay(env.userId, today);

    const stale = materializeSuggestions(env, yDay.id, [jiraSuggestion('VWAM-2')]);
    const again = materializeSuggestions(env, tDay.id, [jiraSuggestion('VWAM-2')]);

    expect(again).toHaveLength(1);
    expect(again[0]!.id).toBe(stale[0]!.id);
    expect(again[0]!.dayId).toBe(tDay.id);

    handleUpdateTask(env, { task_id: stale[0]!.id, status: 'planned' });

    const afterAccept = materializeSuggestions(env, tDay.id, [jiraSuggestion('VWAM-2')]);

    expect(afterAccept).toHaveLength(0);
  });
});

describe('add_task as_suggestion', () => {
  it('creates a suggested-status task', async () => {
    await handleStartDay(env, {});

    const t = handleAddTask(env, { text: 'maybe do this', as_suggestion: true });

    expect(t!.status).toBe('suggested');
  });
});
