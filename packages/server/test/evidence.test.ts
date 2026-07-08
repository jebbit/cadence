import { describe, expect, it, beforeEach } from 'vitest';
import { eq } from 'drizzle-orm';

import { makeTestEnv, type TestEnv } from './helpers.js';
import { reconcileEvidence, type EvidenceChecker, type EvidenceFinding } from '../src/domain/evidence.js';
import { defaultCheckers, isJiraKey } from '../src/domain/evidence_sources.js';
import { handleStartDay } from '../src/tools/start_day.js';
import { handleAddTask } from '../src/tools/add_task.js';
import { taskSignals } from '../src/db/schema.js';
import { ensureDay } from '../src/domain/days.js';
import { todayInTz } from '../src/domain/time.js';

let env: TestEnv;

beforeEach(() => {
  env = makeTestEnv('UTC');
});

const fixedChecker = (entries: Array<[string, EvidenceFinding]>): EvidenceChecker => {
  return async () => new Map(entries);
};

describe('reconcileEvidence', () => {
  it('auto-completes a jira task whose issue is done, with a provenance signal', async () => {
    await handleStartDay(env, {});
    const t = handleAddTask(env, { text: 'fix 502', source: 'jira', external_ref: 'VWAM-593' });
    const day = ensureDay(env.userId, todayInTz(env.tz));

    const completions = await reconcileEvidence(env, day.id, {
      jira: fixedChecker([
        ['VWAM-593', { ref: 'VWAM-593', done: true, summary: 'Jira VWAM-593 → Done' }],
      ]),
    });

    expect(completions).toHaveLength(1);
    expect(completions[0]!.task.status).toBe('done');
    expect(completions[0]!.evidence_summary).toBe('Jira VWAM-593 → Done');

    const signals = env.db
      .select()
      .from(taskSignals)
      .where(eq(taskSignals.taskId, t!.id))
      .all();
    const completion = signals.find((s) => s.kind === 'completion');

    expect(completion).toBeDefined();
    expect(JSON.parse(completion!.value)).toMatchObject({
      auto: true,
      evidence_source: 'jira',
      evidence_ref: 'VWAM-593',
    });
  });

  it('leaves not-done tasks alone and skips sources without a checker', async () => {
    await handleStartDay(env, {});
    handleAddTask(env, { text: 'still open', source: 'jira', external_ref: 'VWAM-601' });
    handleAddTask(env, { text: 'gh thing', source: 'github', external_ref: 'https://github.com/x/y/pull/1' });
    const day = ensureDay(env.userId, todayInTz(env.tz));

    const completions = await reconcileEvidence(env, day.id, {
      jira: fixedChecker([
        ['VWAM-601', { ref: 'VWAM-601', done: false, summary: 'Jira VWAM-601 → In Progress' }],
      ]),
    });

    expect(completions).toHaveLength(0);
  });

  it('swallows a throwing checker', async () => {
    await handleStartDay(env, {});
    handleAddTask(env, { text: 'boom', source: 'jira', external_ref: 'VWAM-9' });
    const day = ensureDay(env.userId, todayInTz(env.tz));

    const completions = await reconcileEvidence(env, day.id, {
      jira: async () => {
        throw new Error('network down');
      },
    });

    expect(completions).toHaveLength(0);
  });
});

describe('defaultCheckers', () => {
  it('returns no checkers when nothing is configured (test env)', () => {
    const checkers = defaultCheckers();

    expect(checkers.jira).toBeUndefined();
    expect(checkers.github).toBeUndefined();
  });
});

describe('start_day evidence wiring', () => {
  it('reports auto-completions and drops them from carried_over', async () => {
    const first = await handleStartDay(env, {});
    handleAddTask(env, { text: 'merged already', source: 'jira', external_ref: 'VWAM-7' });

    const result = await handleStartDay(env, {}, {
      jira: fixedChecker([['VWAM-7', { ref: 'VWAM-7', done: true, summary: 'Jira VWAM-7 → Done' }]]),
    });

    expect(first.auto_completed).toHaveLength(0);
    expect(result.auto_completed).toHaveLength(1);
    expect(result.auto_completed[0]!.task.text).toBe('merged already');
  });
});

describe('isJiraKey', () => {
  it('accepts well-formed issue keys', () => {
    expect(isJiraKey('VWAM-593')).toBe(true);
    expect(isJiraKey('AEO-1')).toBe(true);
    expect(isJiraKey('ABC123-42')).toBe(true);
  });

  it('rejects anything that could smuggle JQL', () => {
    expect(isJiraKey('VWAM-1) OR key in (VWAM-2')).toBe(false);
    expect(isJiraKey('vwam-1')).toBe(false);
    expect(isJiraKey('not a key')).toBe(false);
    expect(isJiraKey('')).toBe(false);
    expect(isJiraKey('-5')).toBe(false);
  });
});
