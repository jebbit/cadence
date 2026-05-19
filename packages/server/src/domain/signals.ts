import { getDb } from '../db/client.js';
import { taskSignals } from '../db/schema.js';
import { newId } from './ids.js';
import { nowIso } from './time.js';

export type SignalKind =
  | 'estimate'
  | 'completion'
  | 'carry'
  | 'procrastination'
  | 'pattern_inference';

export function recordSignal(
  taskId: string,
  kind: SignalKind,
  value: Record<string, unknown>,
): void {
  getDb()
    .insert(taskSignals)
    .values({
      id: newId(),
      taskId,
      kind,
      value: JSON.stringify(value),
      recordedAt: nowIso(),
    })
    .run();
}
