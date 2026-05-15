import type { CadenceDb } from '../db/client.js';

/**
 * The learning loop — this is the core piece left as builder work.
 *
 * `end_day()` calls this AFTER marking the day as ended. Whatever you return
 * is persisted via `record_pattern`. Returning an empty array is a valid no-op.
 *
 * See `./README.md` for the contract details and three suggested approaches
 * (rule-based, LLM-extracted, hybrid).
 *
 * TODO(builder): implement.
 */

export interface ExtractInput {
  db: CadenceDb;
  userId: string;
  /** The day that just ended — typically passed by end_day() after marking ended_at. */
  dayId: string;
  /** Existing patterns the agent has already recorded (non-superseded). */
  existingPatterns: ApiPatternShape[];
}

export interface ExtractedPattern {
  pattern_key: string;
  pattern_kind: 'velocity' | 'estimate_bias' | 'procrastination' | 'energy';
  observation: string;
  confidence: number;
  sample_size: number;
  /** If this pattern replaces a previous one, populate with that pattern's id. */
  supersedes_id?: string;
}

/**
 * Shape of an already-recorded pattern, as the extractor receives them.
 * Mirrors what `cadence_get_patterns` returns. Builder may import the
 * canonical type from `tools/record_pattern.ts` once that's implemented.
 */
export interface ApiPatternShape {
  id: string;
  user_id: string;
  pattern_key: string;
  pattern_kind: string;
  observation: string;
  confidence: number;
  sample_size: number;
  computed_at: string;
  superseded_at: string | null;
}

export function extractPatterns(_input: ExtractInput): ExtractedPattern[] {
  // TODO(builder): implement the learning loop. See ./README.md for approaches.
  // Returning [] is the no-op default — end_day() runs cleanly, no new patterns
  // are written. You can ship this empty and iterate.
  return [];
}
