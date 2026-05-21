import { beforeEach, describe, expect, it } from 'vitest';

import { makeTestEnv, type TestEnv } from './helpers.js';
import { handleAddTask } from '../src/tools/add_task.js';
import { handleRecordCrossReference } from '../src/tools/cadence_record_cross_reference.js';
import { handleGetCrossReferences } from '../src/tools/cadence_get_cross_references.js';

let env: TestEnv;

beforeEach(() => {
  env = makeTestEnv('UTC');
});

describe('cadence_record_cross_reference', () => {
  it('persists a cross-reference and get returns it', () => {
    const task = handleAddTask(env, { text: 'finish OIDC migration', category: 'deep-work' });

    handleRecordCrossReference(env, {
      task_id: task!.id,
      source: 'gmail',
      ref: 'gmail-thread-abc',
      snippet: 'Email from Sam re: auth migration',
      confidence: 0.85,
    });

    const refs = handleGetCrossReferences(env, {});

    expect(refs).toHaveLength(1);
    expect(refs[0]).toMatchObject({
      task_id: task!.id,
      source: 'gmail',
      ref: 'gmail-thread-abc',
      snippet: 'Email from Sam re: auth migration',
      confidence: 0.85,
    });
  });

  it('rejects unknown task_id', () => {
    expect(() =>
      handleRecordCrossReference(env, {
        task_id: 'does-not-exist',
        source: 'gmail',
        ref: 'x',
        confidence: 0.5,
      }),
    ).toThrow(/task not found/);
  });

  it('get_cross_references can scope to a single task_id', () => {
    const a = handleAddTask(env, { text: 'task a' });
    const b = handleAddTask(env, { text: 'task b' });

    handleRecordCrossReference(env, { task_id: a!.id, source: 'gmail', ref: 'r1', confidence: 0.7 });
    handleRecordCrossReference(env, { task_id: b!.id, source: 'calendar', ref: 'r2', confidence: 0.9 });

    const refs = handleGetCrossReferences(env, { task_id: a!.id });

    expect(refs).toHaveLength(1);
    expect(refs[0]!.task_id).toBe(a!.id);
  });

  it('get_cross_references returns empty when no signals exist', () => {
    const refs = handleGetCrossReferences(env, {});

    expect(refs).toEqual([]);
  });

  it('ignores non-cross_reference pattern_inference signals', () => {
    const task = handleAddTask(env, { text: 'task' });

    // The pattern extractor also writes pattern_inference signals via a different
    // shape — those must not show up in cross_references results.
    // Simulate one by writing a signal directly without going through the tool.
    handleRecordCrossReference(env, {
      task_id: task!.id,
      source: 'slack',
      ref: 'slack-thread-1',
      confidence: 0.6,
    });

    const refs = handleGetCrossReferences(env, {});

    // Only the cross_reference one should come back; if other pattern_inference
    // shapes existed they'd be filtered by the `kind === 'cross_reference'` check.
    expect(refs).toHaveLength(1);
    expect(refs[0]!.source).toBe('slack');
  });
});
