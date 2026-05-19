import type { userPatterns } from '../db/schema.js';

export type PatternRow = typeof userPatterns.$inferSelect;

export type ApiPattern = {
  id: string;
  user_id: string;
  pattern_key: string;
  pattern_kind: string;
  sample_size: number;
  observation: string;
  confidence: number;
  computed_at: string;
  superseded_at: string | null;
};

export function toApiPattern(row: PatternRow): ApiPattern {
  return {
    id: row.id,
    user_id: row.userId,
    pattern_key: row.patternKey,
    pattern_kind: row.patternKind,
    sample_size: row.sampleSize,
    observation: row.observation,
    confidence: row.confidence,
    computed_at: row.computedAt,
    superseded_at: row.supersededAt,
  };
}
