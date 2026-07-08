import { and, eq, gte, ne } from 'drizzle-orm';
import { getDb } from '../db/client.js';
import { days, tasks } from '../db/schema.js';
import { daysAgo, nowIso } from '../domain/time.js';
import { medianDailyThroughput } from '../domain/throughput.js';

/**
 * Rule-based pattern extractor — runs at end_day(). Examines the last
 * EXTRACT_WINDOW_DAYS of tasks and emits observations about the user's
 * velocity, estimate bias, and procrastination tendencies.
 *
 * Heuristics:
 *   1. category → completion rate    (velocity / procrastination)
 *   2. source   → carry rate          (procrastination)
 *   3. size_estimate vs size_actual   (estimate_bias)
 *
 * The extractor is intentionally conservative: it requires a minimum sample
 * size before emitting a pattern and supersedes older same-key patterns.
 */

export interface ExtractInput {
  userId: string;
  tz: string;
  dayId: string;
  existingPatterns: ApiPatternShape[];
}

export interface ExtractedPattern {
  pattern_key: string;
  pattern_kind: 'velocity' | 'estimate_bias' | 'procrastination' | 'energy';
  observation: string;
  confidence: number;
  sample_size: number;
  supersedes_id?: string;
}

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

const EXTRACT_WINDOW_DAYS = 14;
const MIN_SAMPLE = 5;

type TaskRow = typeof tasks.$inferSelect;

function findExistingId(
  existing: ApiPatternShape[],
  key: string,
  kind: ExtractedPattern['pattern_kind'],
): string | undefined {
  return existing.find((p) => p.pattern_key === key && p.pattern_kind === kind)?.id;
}

function groupBy<T>(rows: T[], keyFn: (r: T) => string | null): Map<string, T[]> {
  return rows.reduce((acc, r) => {
    const k = keyFn(r);
    if (k === null) return acc;

    const bucket = acc.get(k) ?? [];
    bucket.push(r);
    acc.set(k, bucket);

    return acc;
  }, new Map<string, T[]>());
}

function categoryPatterns(rows: TaskRow[], existing: ApiPatternShape[]): ExtractedPattern[] {
  const byCategory = groupBy(rows, (t) => t.category);

  return Array.from(byCategory.entries()).flatMap(([category, items]): ExtractedPattern[] => {
    if (items.length < MIN_SAMPLE) return [];

    const done = items.filter((t) => t.status === 'done').length;
    const rate = done / items.length;
    const key = `category:${category}`;

    if (rate >= 0.8) {
      return [{
        pattern_key: key,
        pattern_kind: 'velocity' as const,
        observation: `You consistently finish "${category}" tasks (${done}/${items.length} in the last ${EXTRACT_WINDOW_DAYS} days).`,
        confidence: Math.min(0.95, 0.6 + items.length / 30),
        sample_size: items.length,
        supersedes_id: findExistingId(existing, key, 'velocity'),
      }];
    }

    if (rate <= 0.3) {
      return [{
        pattern_key: key,
        pattern_kind: 'procrastination' as const,
        observation: `"${category}" tasks tend to stall — only ${done}/${items.length} finished in the last ${EXTRACT_WINDOW_DAYS} days.`,
        confidence: Math.min(0.9, 0.55 + items.length / 30),
        sample_size: items.length,
        supersedes_id: findExistingId(existing, key, 'procrastination'),
      }];
    }

    return [];
  });
}

function sourceCarryPatterns(rows: TaskRow[], existing: ApiPatternShape[]): ExtractedPattern[] {
  const bySource = groupBy(rows, (t) => t.source);

  return Array.from(bySource.entries()).flatMap(([source, items]): ExtractedPattern[] => {
    if (items.length < MIN_SAMPLE) return [];

    const carried = items.filter((t) => t.carryCount > 0).length;
    const rate = carried / items.length;

    if (rate < 0.5) return [];

    const key = `source:${source}`;
    const label = source.charAt(0).toUpperCase() + source.slice(1);

    return [{
      pattern_key: key,
      pattern_kind: 'procrastination' as const,
      observation: `${label} tasks carry over a lot — ${carried}/${items.length} were deferred at least once.`,
      confidence: Math.min(0.9, 0.5 + rate * 0.4),
      sample_size: items.length,
      supersedes_id: findExistingId(existing, key, 'procrastination'),
    }];
  });
}

const SIZE_ORDER: Record<string, number> = { xs: 1, s: 2, m: 3, l: 4, xl: 5 };

function estimateBiasPatterns(rows: TaskRow[], existing: ApiPatternShape[]): ExtractedPattern[] {
  const withBoth = rows.filter(
    (t) => t.sizeEstimate && t.sizeActual && t.status === 'done',
  );

  const bySize = groupBy(withBoth, (t) => t.sizeEstimate);

  return Array.from(bySize.entries()).flatMap(([estimate, items]): ExtractedPattern[] => {
    if (items.length < MIN_SAMPLE) return [];

    const estOrd = SIZE_ORDER[estimate] ?? 3;
    const meanActual =
      items.reduce((s, t) => s + (SIZE_ORDER[t.sizeActual!] ?? 3), 0) / items.length;
    const drift = meanActual - estOrd;

    if (Math.abs(drift) < 0.5) return [];

    const direction = drift > 0 ? 'larger' : 'smaller';
    const key = `size:${estimate}`;

    return [{
      pattern_key: key,
      pattern_kind: 'estimate_bias' as const,
      observation: `Tasks you estimate "${estimate}" tend to come in ${direction} (avg actual ≈ ${meanActual.toFixed(1)} vs estimate ${estOrd}).`,
      confidence: Math.min(0.9, 0.5 + items.length / 20),
      sample_size: items.length,
      supersedes_id: findExistingId(existing, key, 'estimate_bias'),
    }];
  });
}

export function extractPatterns(input: ExtractInput): ExtractedPattern[] {
  const db = getDb();
  const today = nowIso().slice(0, 10);
  const since = daysAgo(today, EXTRACT_WINDOW_DAYS - 1);

  const recentTasks = db
    .select({ task: tasks })
    .from(tasks)
    .innerJoin(days, eq(tasks.originDayId, days.id))
    .where(and(eq(tasks.userId, input.userId), gte(days.date, since), ne(tasks.status, 'suggested')))
    .all()
    .map((r) => r.task);

  const throughput = medianDailyThroughput({ userId: input.userId, tz: input.tz });

  const throughputPatterns: ExtractedPattern[] = throughput
    ? [{
        pattern_key: 'daily:throughput',
        pattern_kind: 'velocity' as const,
        observation: `You finish a median of ${throughput.median} task(s) on active days (last ${EXTRACT_WINDOW_DAYS} days).`,
        confidence: Math.min(0.9, 0.5 + throughput.activeDays / 20),
        sample_size: throughput.activeDays,
        supersedes_id: findExistingId(input.existingPatterns, 'daily:throughput', 'velocity'),
      }]
    : [];

  if (recentTasks.length === 0) return [...throughputPatterns];

  return [
    ...categoryPatterns(recentTasks, input.existingPatterns),
    ...sourceCarryPatterns(recentTasks, input.existingPatterns),
    ...estimateBiasPatterns(recentTasks, input.existingPatterns),
    ...throughputPatterns,
  ];
}
