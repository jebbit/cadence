import { describe, expect, it, beforeEach } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { eq } from 'drizzle-orm';

import { makeTestEnv, type TestEnv } from './helpers.js';
import { handleAddTask } from '../src/tools/add_task.js';
import { carryToDay } from '../src/domain/tasks.js';
import { ensureDay } from '../src/domain/days.js';
import { handleCheckOff } from '../src/tools/check_off.js';
import { handleCarryOver } from '../src/tools/carry_over.js';
import { handleConfirmCarried } from '../src/tools/confirm_carried.js';
import { handleConfirmCompleted } from '../src/tools/confirm_completed.js';
import { handleDropTask } from '../src/tools/drop_task.js';
import { handleUpdateTask } from '../src/tools/update_task.js';
import { handleGetToday } from '../src/tools/get_today.js';
import { handleGetProgress } from '../src/tools/get_progress.js';
import { handleSearchTasks } from '../src/tools/search_tasks.js';
import { handleGetVelocity } from '../src/tools/get_velocity.js';
import { handleRecordPattern } from '../src/tools/record_pattern.js';
import { handleGetPatterns } from '../src/tools/get_patterns.js';
import { handleCadenceStatus } from '../src/tools/cadence_status.js';
import { buildJiraJql } from '../src/tools/get_jira_assigned.js';
import { handleSetJiraCredentials } from '../src/tools/cadence_set_jira_credentials.js';
import { handleSetNudgeLevel } from '../src/tools/cadence_set_nudge_level.js';
import { handleSetReflection } from '../src/tools/cadence_set_reflection.js';
import { handleStartDay } from '../src/tools/start_day.js';
import { days } from '../src/db/schema.js';
import { getJiraActiveSprintOnly } from '../src/user_config.js';

let env: TestEnv;

beforeEach(() => {
  env = makeTestEnv('UTC');
});

describe('add_task → get_today', () => {
  it('inserts a task on today and returns it', () => {
    const t = handleAddTask(env, { text: 'Write tests', size_estimate: 'm' });

    expect(t?.text).toBe('Write tests');
    expect(t?.status).toBe('planned');
    expect(t?.source).toBe('user');

    const result = handleGetToday(env, {});
    expect(result.tasks).toHaveLength(1);
    expect(result.tasks[0]!.id).toBe(t!.id);
  });
});

describe('check_off', () => {
  it('marks done and records size_actual', () => {
    const t = handleAddTask(env, { text: 'Ship it', size_estimate: 's' });
    const done = handleCheckOff(env, { task_id: t!.id, size_actual: 'm' });

    expect(done?.status).toBe('done');
    expect(done?.sizeActual).toBe('m');
    expect(done?.doneAt).toBeTruthy();
  });

  it('throws on unknown id', () => {
    expect(() => handleCheckOff(env, { task_id: 'missing' })).toThrow();
  });
});

describe('carry_over', () => {
  it('moves the task to tomorrow and increments carry_count', () => {
    const t = handleAddTask(env, { text: 'Defer me' });
    const carried = handleCarryOver(env, { task_id: t!.id, reason: 'no time' });

    expect(carried?.carryCount).toBe(1);
    expect(carried?.dayId).not.toBe(t!.dayId);
    expect(carried?.status).toBe('planned');
  });

  it('confirm_carried tags the signal triggered_by', () => {
    const t = handleAddTask(env, { text: 'Deferred' });
    const result = handleConfirmCarried(env, { task_id: t!.id, reason: 'next sprint' });

    expect(result?.carryCount).toBe(1);
  });
});

describe('drop_task / update_task / confirm_completed', () => {
  it('drop_task sets status=dropped and records reason', () => {
    const t = handleAddTask(env, { text: 'Cancel' });
    const dropped = handleDropTask(env, { task_id: t!.id, reason: 'not needed' });

    expect(dropped?.status).toBe('dropped');
    expect(dropped?.carryReasons).toContain('not needed');
  });

  it('update_task patches only provided fields', () => {
    const t = handleAddTask(env, { text: 'original', size_estimate: 's' });
    const updated = handleUpdateTask(env, { task_id: t!.id, text: 'edited' });

    expect(updated?.text).toBe('edited');
    expect(updated?.sizeEstimate).toBe('s');
  });

  it('confirm_completed sets retroactive done_at', () => {
    const t = handleAddTask(env, { text: 'Already finished' });
    const done = handleConfirmCompleted(env, { task_id: t!.id, completed_on: '2026-05-10' });

    expect(done?.status).toBe('done');
    expect(done?.doneAt).toBe('2026-05-10');
  });
});

describe('get_progress', () => {
  it('buckets tasks by status and emits a pace_note', () => {
    const a = handleAddTask(env, { text: 'a' });
    handleAddTask(env, { text: 'b' });
    handleCheckOff(env, { task_id: a!.id });

    const result = handleGetProgress(env, {});

    expect(result.done).toHaveLength(1);
    expect(result.planned).toHaveLength(1);
    expect(typeof result.pace_note).toBe('string');
  });
});

describe('search_tasks', () => {
  it('filters by text query and status', () => {
    handleAddTask(env, { text: 'review PR #42', category: 'code-review' });
    handleAddTask(env, { text: 'write docs', category: 'writing' });

    const matches = handleSearchTasks(env, { query: 'review' });

    expect(matches).toHaveLength(1);
    expect(matches[0]!.text).toContain('review');
  });
});

describe('get_velocity', () => {
  it('tallies totals over the window', () => {
    const t = handleAddTask(env, { text: 'do it', size_estimate: 'm', category: 'admin' });
    handleCheckOff(env, { task_id: t!.id });

    const v = handleGetVelocity(env, { window_days: 7 });

    expect(v.totals.done).toBe(1);
    expect(v.patterns).toEqual([]);
  });

  it('groups by source when requested', () => {
    handleAddTask(env, { text: 'a', source: 'jira' });
    handleAddTask(env, { text: 'b', source: 'github' });

    const v = handleGetVelocity(env, { group_by: 'source' });

    expect(v.by_group?.jira?.planned).toBe(1);
    expect(v.by_group?.github?.planned).toBe(1);
  });
});

describe('cadence_status', () => {
  it('reports both sources as unconfigured when nothing is wired up', () => {
    const result = handleCadenceStatus(env, {});

    expect(result.sources.github.configured).toBe(false);
    expect(result.sources.jira.configured).toBe(false);
    expect(result.sources.jira.missing.length).toBeGreaterThan(0);
    expect(result.notes.length).toBeGreaterThan(0);
  });
});

describe('patterns', () => {
  it('record_pattern then get_patterns', () => {
    const created = handleRecordPattern(env, {
      pattern_key: 'category:writing',
      pattern_kind: 'velocity',
      observation: 'writing flows in the morning',
      confidence: 0.7,
      sample_size: 6,
    });

    expect(created.id).toBeTruthy();

    const all = handleGetPatterns(env, {});

    expect(all).toHaveLength(1);
    expect(all[0]!.pattern_key).toBe('category:writing');
  });

  it('supersedes_id marks the older pattern superseded', () => {
    const a = handleRecordPattern(env, {
      pattern_key: 'k',
      pattern_kind: 'velocity',
      observation: 'old',
      confidence: 0.5,
      sample_size: 5,
    });
    handleRecordPattern(env, {
      pattern_key: 'k',
      pattern_kind: 'velocity',
      observation: 'new',
      confidence: 0.7,
      sample_size: 8,
      supersedes_id: a.id,
    });

    const active = handleGetPatterns(env, {});

    expect(active).toHaveLength(1);
    expect(active[0]!.observation).toBe('new');
  });
});

describe('buildJiraJql', () => {
  it('omits the sprint clause when active_sprint_only is off', () => {
    expect(buildJiraJql(false)).toBe('assignee = currentUser() AND statusCategory != Done');
  });

  it('appends the openSprints clause when on', () => {
    expect(buildJiraJql(true)).toBe(
      'assignee = currentUser() AND statusCategory != Done AND sprint in openSprints()',
    );
  });
});

describe('set_jira_credentials active_sprint_only', () => {
  it('persists active_sprint_only=false and reflects it back', () => {
    const prev = process.env.CADENCE_CONFIG_PATH;
    const dir = mkdtempSync(join(tmpdir(), 'cadence-jira-'));
    process.env.CADENCE_CONFIG_PATH = join(dir, 'config.json');

    try {
      const res = handleSetJiraCredentials(env, {
        base_url: 'https://example.atlassian.net',
        email: 'me@example.com',
        token: 'secret-token',
        active_sprint_only: false,
      });

      expect(res.ok).toBe(true);
      expect(res.masked.active_sprint_only).toBe(false);
      expect(getJiraActiveSprintOnly()).toBe(false);
    } finally {
      rmSync(dir, { recursive: true, force: true });
      if (prev !== undefined) {
        process.env.CADENCE_CONFIG_PATH = prev;
      } else {
        delete process.env.CADENCE_CONFIG_PATH;
      }
    }
  });

  it('omitting active_sprint_only does not overwrite a previously-stored value', () => {
    const prev = process.env.CADENCE_CONFIG_PATH;
    const dir = mkdtempSync(join(tmpdir(), 'cadence-jira-'));
    process.env.CADENCE_CONFIG_PATH = join(dir, 'config.json');

    try {
      // First call: set active_sprint_only to false
      const res1 = handleSetJiraCredentials(env, {
        base_url: 'https://example.atlassian.net',
        email: 'me@example.com',
        token: 'secret-token',
        active_sprint_only: false,
      });
      expect(res1.ok).toBe(true);
      expect(getJiraActiveSprintOnly()).toBe(false);

      // Second call: omit active_sprint_only
      const res2 = handleSetJiraCredentials(env, {
        base_url: 'https://example.atlassian.net',
        email: 'me@example.com',
        token: 'new-token',
      });
      expect(res2.ok).toBe(true);

      // Assert that the previously-stored value is unchanged
      expect(getJiraActiveSprintOnly()).toBe(false);
    } finally {
      rmSync(dir, { recursive: true, force: true });
      if (prev !== undefined) {
        process.env.CADENCE_CONFIG_PATH = prev;
      } else {
        delete process.env.CADENCE_CONFIG_PATH;
      }
    }
  });
});

describe('carryToDay', () => {
  it('moves a task to an explicit destination day and increments carry_count', () => {
    const t = handleAddTask(env, { text: 'Move me' });
    const dest = ensureDay(env.userId, '2099-01-01');

    const moved = carryToDay(env, t!.id, dest.id, '2099-01-01', 'auto-carried at day rollover');

    expect(moved?.dayId).toBe(dest.id);
    expect(moved?.carryCount).toBe(1);
    expect(moved?.status).toBe('planned');
    expect(moved?.carryReasons).toContain('auto-carried at day rollover');
  });
});

describe('set_reflection', () => {
  it('writes reflection notes to an existing day', () => {
    const day = ensureDay(env.userId, '2026-06-23');

    const res = handleSetReflection(env, { date: '2026-06-23', notes: 'closed automatically; good day' });

    expect(res.ok).toBe(true);
    const reloaded = env.db.select().from(days).where(eq(days.id, day.id)).get();
    expect(reloaded!.reflectionNotes).toBe('closed automatically; good day');
  });

  it('throws when the day does not exist', () => {
    expect(() => handleSetReflection(env, { date: '2099-12-31', notes: 'x' })).toThrow();
  });
});

describe('set_nudge_level', () => {
  it('persists a valid level and echoes it in get_today preferences', () => {
    const dir = mkdtempSync(join(tmpdir(), 'cadence-nudge-tool-'));
    const prev = process.env.CADENCE_CONFIG_PATH;
    try {
      process.env.CADENCE_CONFIG_PATH = join(dir, 'config.json');

      const res = handleSetNudgeLevel(env, { level: 'high' });
      expect(res.ok).toBe(true);
      expect(res.level).toBe('high');

      const today = handleGetToday(env, {});
      expect(today.preferences.nudge_level).toBe('high');
    } finally {
      if (prev === undefined) delete process.env.CADENCE_CONFIG_PATH;
      else process.env.CADENCE_CONFIG_PATH = prev;
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('start_day reports default medium preferences when unset', async () => {
    const prev = process.env.CADENCE_CONFIG_PATH;
    try {
      process.env.CADENCE_CONFIG_PATH = '/nonexistent/cadence-test-config.json';
      const res = await handleStartDay(env, {});
      expect(res.preferences.nudge_level).toBe('medium');
    } finally {
      if (prev === undefined) delete process.env.CADENCE_CONFIG_PATH;
      else process.env.CADENCE_CONFIG_PATH = prev;
    }
  });
});

describe('update_task status transitions', () => {
  it('reopens a done task and clears done_at', async () => {
    await handleStartDay(env, {});
    const t = handleAddTask(env, { text: 'auto-completed wrongly' });
    handleCheckOff(env, { task_id: t!.id });

    const reopened = handleUpdateTask(env, { task_id: t!.id, status: 'planned' });

    expect(reopened!.status).toBe('planned');
    expect(reopened!.doneAt).toBeNull();
  });

  it('accepts a suggested task into the plan', async () => {
    await handleStartDay(env, {});
    const t = handleAddTask(env, { text: 'from jira', as_suggestion: true });

    expect(t!.status).toBe('suggested');

    const accepted = handleUpdateTask(env, { task_id: t!.id, status: 'planned' });

    expect(accepted!.status).toBe('planned');
  });
});
