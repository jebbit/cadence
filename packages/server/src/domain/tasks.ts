import type { CadenceDb } from '../db/client.js';
import type { tasks } from '../db/schema.js';

/**
 * Task-level read/parse helpers. Mutations live inside the tool handlers
 * themselves; these are pure-ish reads and JSON helpers used in multiple
 * places.
 *
 * TODO(builder): implement.
 */

export type Task = typeof tasks.$inferSelect;
export type TaskStatus = 'planned' | 'in_progress' | 'done' | 'dropped' | 'carried';
export type TaskSize = 'xs' | 's' | 'm' | 'l' | 'xl';

export function getTaskById(_db: CadenceDb, _id: string): Task | undefined {
  throw new Error('not implemented: getTaskById');
}

export function tasksForDay(_db: CadenceDb, _dayId: string): Task[] {
  throw new Error('not implemented: tasksForDay');
}

export function tasksByIds(_db: CadenceDb, _ids: string[]): Task[] {
  throw new Error('not implemented: tasksByIds');
}

/** Parses the JSON stored in `tasks.carry_reasons`. Returns [] on invalid JSON. */
export function parseCarryReasons(
  _raw: string,
): Array<{ date: string; reason: string }> {
  throw new Error('not implemented: parseCarryReasons');
}

/** Appends an entry and returns the new JSON string. */
export function appendCarryReason(
  _raw: string,
  _entry: { date: string; reason: string },
): string {
  throw new Error('not implemented: appendCarryReason');
}
