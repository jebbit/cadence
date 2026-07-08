import { z } from 'zod';
import { and, eq, inArray, lt } from 'drizzle-orm';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { wrap, toolRegistrars, type ToolContext } from './registry.js';
import { config } from '../config.js';
import { getDb } from '../db/client.js';
import { days, forgottenSuppression, tasks } from '../db/schema.js';
import { ensureDay, getDayByDate } from '../domain/days.js';
import { newId } from '../domain/ids.js';
import { getTaskById, parseCarryReasons, type Task } from '../domain/tasks.js';
import { daysAgo, hoursBetween, nowIso, todayInTz } from '../domain/time.js';
import {
  handleGetGithubReviewRequests,
  type GithubItem,
} from './get_github_review_requests.js';
import { handleGetJiraAssigned, type JiraItem } from './get_jira_assigned.js';
import { queryActivePatterns } from './get_patterns.js';
import { type ApiPattern } from './_patterns.js';
import { reconcileRollover } from '../domain/rollover.js';
import { reconcileEvidence, type AutoCompletion, type EvidenceCheckers } from '../domain/evidence.js';
import { defaultCheckers } from '../domain/evidence_sources.js';
import { getNudgeLevel, type NudgeLevel } from '../user_config.js';

const InputSchema = z.object({
  date: z.string().optional(),
});

type Input = z.infer<typeof InputSchema>;

export type ExternalSuggestion =
  | { source: 'jira'; external_ref: string; text: string; meta: JiraItem }
  | { source: 'github'; external_ref: string; text: string; meta: GithubItem };

export type UnconfiguredSource = {
  source: 'jira' | 'github';
  missing: string[];
};

export type StartDayResult = {
  date: string;
  carried_over: Task[];
  forgotten_check_offs: Task[];
  external_suggestions: ExternalSuggestion[];
  suggested_tasks: Task[];
  /** Sources that were checked but aren't wired up — the agent surfaces these once per session. */
  unconfigured_sources: UnconfiguredSource[];
  user_patterns: ApiPattern[];
  yesterday_summary: string;
  preferences: { nudge_level: NudgeLevel };
  auto_completed: AutoCompletion[];
};

function hasRecentCarryReason(carryReasonsRaw: string, today: string, withinDays: number): boolean {
  const reasons = parseCarryReasons(carryReasonsRaw);
  if (reasons.length === 0) return false;

  const cutoff = daysAgo(today, withinDays);

  return reasons.some((r) => r.date >= cutoff);
}

function buildYesterdaySummary(ctx: ToolContext, today: string): string {
  const yesterday = daysAgo(today, 1);
  const yDay = getDayByDate(ctx.userId, yesterday);
  if (!yDay) return '';

  const yTasks = getDb().select().from(tasks).where(eq(tasks.dayId, yDay.id)).all();
  if (yTasks.length === 0) return '';

  const done = yTasks.filter((t) => t.status === 'done').length;
  const dropped = yTasks.filter((t) => t.status === 'dropped').length;
  const carried = yTasks.filter((t) => t.carryCount > 0 && t.dayId !== yDay.id).length;

  return `Yesterday: ${done} done, ${carried} carried, ${dropped} dropped (${yTasks.length} planned).`;
}

async function gatherExternalSuggestions(): Promise<{
  suggestions: ExternalSuggestion[];
  unconfigured: UnconfiguredSource[];
}> {
  const [jiraResult, githubResult] = await Promise.all([
    handleGetJiraAssigned(),
    Promise.resolve(handleGetGithubReviewRequests()),
  ]);

  const suggestions: ExternalSuggestion[] = [];
  const unconfigured: UnconfiguredSource[] = [];

  if (jiraResult.configured) {
    jiraResult.items.forEach((j) => {
      suggestions.push({ source: 'jira', external_ref: j.key, text: j.title, meta: j });
    });
  } else {
    unconfigured.push({ source: 'jira', missing: jiraResult.missing });
  }

  if (githubResult.configured) {
    githubResult.items.forEach((g) => {
      suggestions.push({
        source: 'github',
        external_ref: g.url,
        text: `Review ${g.repo}#${g.pr_number}: ${g.title}`,
        meta: g,
      });
    });
  } else {
    unconfigured.push({ source: 'github', missing: githubResult.missing });
  }

  return { suggestions, unconfigured };
}

const CATEGORY_BY_SOURCE: Record<ExternalSuggestion['source'], string> = {
  github: 'review',
  jira: 'code',
};

/**
 * Inserts/dedups external suggestions as `suggested`-status task rows, keyed
 * by `external_ref`. A ref with a live (non-suggested, non-dropped) task is
 * skipped; a stale `suggested` row from a prior day is re-pointed to today's
 * day rather than duplicated.
 */
export function materializeSuggestions(
  ctx: ToolContext,
  dayId: string,
  suggestions: ExternalSuggestion[],
): Task[] {
  const db = getDb();

  return suggestions.flatMap((s) => {
    const existing = db
      .select()
      .from(tasks)
      .where(and(eq(tasks.userId, ctx.userId), eq(tasks.externalRef, s.external_ref)))
      .all()
      .filter((t) => t.status !== 'dropped');

    const live = existing.find((t) => t.status !== 'suggested');

    if (live) return [];

    const stale = existing.find((t) => t.status === 'suggested');

    if (stale) {
      if (stale.dayId !== dayId) {
        db.update(tasks).set({ dayId }).where(eq(tasks.id, stale.id)).run();
      }

      return [getTaskById(stale.id)!];
    }

    const id = newId();

    db.insert(tasks)
      .values({
        id,
        userId: ctx.userId,
        dayId,
        originDayId: dayId,
        source: s.source,
        externalRef: s.external_ref,
        text: s.text,
        status: 'suggested',
        category: CATEGORY_BY_SOURCE[s.source],
      })
      .run();

    return [getTaskById(id)!];
  });
}

export async function handleStartDay(
  ctx: ToolContext,
  input: Input,
  checkers: EvidenceCheckers = defaultCheckers(),
): Promise<StartDayResult> {
  reconcileRollover(ctx);

  const today = input.date ?? todayInTz(ctx.tz);
  const day = ensureDay(ctx.userId, today);
  const db = getDb();

  // Idempotent per local day (§3.8): first call sets startedAt, later calls
  // recompute the same payload. The suppression table prevents re-emission
  // of forgotten_check_offs across calls.
  if (day.startedAt === null) {
    db.update(days).set({ startedAt: nowIso() }).where(eq(days.id, day.id)).run();
  }

  // Reconcile evidence BEFORE reading today's tasks, so any auto-completions
  // are reflected in every downstream bucket (carried_over, etc).
  const autoCompleted = await reconcileEvidence(ctx, day.id, checkers);

  // carried_over: tasks anchored to TODAY with carry_count>0 and a recent reason.
  const todaysTasks = db.select().from(tasks).where(eq(tasks.dayId, day.id)).all();

  const carriedOver = todaysTasks.filter(
    (t) =>
      t.status === 'planned' &&
      t.carryCount > 0 &&
      hasRecentCarryReason(t.carryReasons, today, 2),
  );

  // forgotten_check_offs: planned tasks on PRIOR days that were never moved,
  //   i.e. carry_count===0 OR no carry reason within the last N days.
  const priorPlanned = db
    .select({ task: tasks })
    .from(tasks)
    .innerJoin(days, eq(tasks.dayId, days.id))
    .where(
      and(
        eq(tasks.userId, ctx.userId),
        eq(tasks.status, 'planned'),
        lt(days.date, today),
      ),
    )
    .all()
    .map((r) => r.task);

  const forgottenCandidates = priorPlanned.filter(
    (t) =>
      t.carryCount === 0 ||
      !hasRecentCarryReason(t.carryReasons, today, config.forgottenAgeThresholdDays),
  );

  // §3.8: suppress tasks surfaced within the last 6 hours.
  const now = nowIso();
  const candidateIds = forgottenCandidates.map((t) => t.id);

  const suppressedIds = new Set(
    (candidateIds.length === 0
      ? []
      : db
          .select()
          .from(forgottenSuppression)
          .where(inArray(forgottenSuppression.taskId, candidateIds))
          .all()
    )
      .filter((r) => hoursBetween(r.surfacedAt, now) < config.forgottenSuppressionHours)
      .map((r) => r.taskId),
  );

  const forgottenCheckOffs = forgottenCandidates.filter((t) => !suppressedIds.has(t.id));

  // Refresh suppression timestamps for the tasks we're surfacing now.
  forgottenCheckOffs.forEach((t) => {
    db.insert(forgottenSuppression)
      .values({ taskId: t.id, surfacedAt: now })
      .onConflictDoUpdate({
        target: forgottenSuppression.taskId,
        set: { surfacedAt: now },
      })
      .run();
  });

  const external = await gatherExternalSuggestions();
  const suggestedTasks = materializeSuggestions(ctx, day.id, external.suggestions);
  const userPatterns = queryActivePatterns(ctx, { limit: 5 });
  const yesterdaySummary = buildYesterdaySummary(ctx, today);

  return {
    date: today,
    carried_over: carriedOver,
    forgotten_check_offs: forgottenCheckOffs,
    external_suggestions: external.suggestions,
    suggested_tasks: suggestedTasks,
    unconfigured_sources: external.unconfigured,
    user_patterns: userPatterns,
    yesterday_summary: yesterdaySummary,
    preferences: { nudge_level: getNudgeLevel() },
    auto_completed: autoCompleted,
  };
}

export const register = (server: McpServer, ctx: ToolContext): void => {
  server.registerTool(
    'cadence_start_day',
    {
      description:
        'Starts (or idempotently re-fetches) the day for the given date. Returns carried-over tasks, forgotten check-offs, external suggestions, top patterns, a yesterday summary, and an `unconfigured_sources` list naming any external integrations that need setup (the agent should mention these once per session). Auto-completes open tasks whose Jira issue / GitHub PR is already done (see auto_completed in the result — mention these to the user in one line, do not ask for confirmation).',
      inputSchema: InputSchema,
    },
    async (input) => wrap(await handleStartDay(ctx, input)),
  );
};

toolRegistrars.push(register);
