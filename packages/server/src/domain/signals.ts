import type { CadenceDb } from '../db/client.js';

/**
 * Signal recording — every meaningful agent observation about a task gets
 * a row in `task_signals`. The pattern extractor reads these to build
 * `user_patterns`.
 *
 * TODO(builder): implement against the `task_signals` table.
 * Insert one row with kind + JSON-stringified value.
 */

export type SignalKind =
  | 'estimate'
  | 'completion'
  | 'carry'
  | 'procrastination'
  | 'pattern_inference';

export function recordSignal(
  _db: CadenceDb,
  _taskId: string,
  _kind: SignalKind,
  _value: Record<string, unknown>,
): void {
  throw new Error('not implemented: recordSignal');
}
