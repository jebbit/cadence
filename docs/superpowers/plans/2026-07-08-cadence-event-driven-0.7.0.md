# Cadence 0.7.0 — Event-Driven Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Convert Cadence from model-politeness-driven to event-driven: a SessionStart hook injects a deterministic daily brief, evidence from Jira/GitHub auto-completes tasks with provenance, suggestions become real (but non-committal) task rows, the learning loop gets fed real metadata, and a headless morning routine + calendar capacity make the plan reflect the user's actual day.

**Architecture:** All lifecycle work moves into a new `cadence-mcp brief` CLI path that reuses the exact same handlers as the MCP tools (single source of truth: `handleStartDay`). Evidence checking is a pure domain function with injectable checkers so tests never touch the network. The CLAUDE.md snippet shrinks from "operator instructions" to "how to read the injected brief."

**Tech Stack:** TypeScript (ESM, NodeNext), better-sqlite3 + drizzle-orm, zod, vitest, MCP SDK. Monorepo: `packages/server` (published as `@ofrusch/cadence`), `packages/skill` (markdown shipped to `~/.claude`).

**Design doc:** `docs/superpowers/specs/2026-07-08-cadence-event-driven-design.md`

## Global Constraints

- Run all commands from repo root. Tests: `pnpm -C packages/server test` (vitest). Type check after every code task: `pnpm -C packages/server typecheck` (or `rtk tsc`).
- The `packages/server/skill/` directory is a GENERATED build artifact (`bundle-skill` script copies from `packages/skill/`). NEVER hand-edit `packages/server/skill/` — edit only `packages/skill/` source. `bundle-skill` globs `../skill/commands/*.md`, so new command files are picked up automatically.
- Drizzle migration generation is `pnpm -C packages/server db:generate` (NOT `generate`).
- After editing TypeScript, check LSP diagnostics before marking the task done.
- Code style (Owen's, non-negotiable): generous vertical whitespace — blank line between an assignment and the conditional that consumes it, blank lines between logical chunks. Prefer array methods (`forEach`/`map`/`filter`/`reduce`/`flatMap`) over `for...of` — the only exception is a loop that must `await` sequentially, and even then prefer `Promise.all(xs.map(...))` when parallel is safe.
- `JSON.parse(...) as Shape` followed by defensive optional-chaining is the established repo idiom (see `src/user_config.ts`, `src/cli/doctor.ts`) — match it. No other `as` casts.
- All tests use `makeTestEnv()` from `test/helpers.ts` (in-memory SQLite, external sources neutralized). Never hit real Jira / `gh` in tests.
- `cadence-mcp brief` must NEVER fail loudly: any error → log to stderr, exit 0. It runs on every session start; a crash there breaks the user's editor.
- The brief's network calls are hard-timeboxed: 2500ms per source (`EVIDENCE_TIMEOUT_MS`).
- Commit style from git log: `feat: …`, `feat(skill): …`, `chore: …`. Commit after every task.
- Branch rule (hard, has bitten before): create the branch with a **bare** `git checkout -b <name>` off freshly-pulled local `main`. Never pass `origin/main` as a start point.

---

### Task 0: Branch

- [ ] **Step 1: Create the working branch**

```bash
git checkout main && git pull
git checkout -b feat/cadence-event-driven-0.7.0
git branch -vv   # verify: no upstream set, based on local main
```

---

## Phase 1 — Event-driven foundation

The point of this phase: stop depending on the session model to remember Cadence exists. After Phase 1, a hook injects the day's state into every session, the server auto-completes tasks it can prove are done, and "suggested" becomes a first-class non-committal task state so the agent can write without asking. Every later phase builds on the `suggested` status and the `brief` pipeline, which is why they come first.

### Task 1: `suggested` status + reopen/accept via `update_task`

The `suggested` status is the mechanism for the confirm-first → apply-with-undo flip: external items and agent hunches become real rows the user can sweep, without polluting the plan or the stats. `update_task` gains a `status` field that serves double duty — accepting a suggestion (`suggested → planned`) and undoing a wrong auto-completion (`done → planned`, clearing `done_at`). We deliberately do NOT allow setting `done` through `update_task`; completions must go through `check_off`/`confirm_completed` so a completion signal is always recorded.

The `tasks.status` column is plain text (no SQL enum), so no migration is needed — this is a domain-type + handler change.

**Files:**
- Modify: `packages/server/src/domain/tasks.ts` (TaskStatus type, line 8)
- Modify: `packages/server/src/tools/update_task.ts`
- Test: `packages/server/test/tools.test.ts` (extend)

**Interfaces:**
- Produces: `TaskStatus = 'planned' | 'in_progress' | 'done' | 'dropped' | 'carried' | 'suggested'`
- Produces: `cadence_update_task` accepts `status?: 'planned' | 'in_progress'`; setting it from `done` clears `doneAt`.

- [ ] **Step 1: Write the failing tests** (append to `test/tools.test.ts`)

```ts
describe('update_task status transitions', () => {
  it('accepts a suggested task into the plan', async () => {
    await handleStartDay(env, {});
    const t = handleAddTask(env, { text: 'from jira', as_suggestion: true });

    expect(t!.status).toBe('suggested');

    const accepted = handleUpdateTask(env, { task_id: t!.id, status: 'planned' });

    expect(accepted!.status).toBe('planned');
  });

  it('reopens a done task and clears done_at', async () => {
    await handleStartDay(env, {});
    const t = handleAddTask(env, { text: 'auto-completed wrongly' });
    handleCheckOff(env, { task_id: t!.id });

    const reopened = handleUpdateTask(env, { task_id: t!.id, status: 'planned' });

    expect(reopened!.status).toBe('planned');
    expect(reopened!.doneAt).toBeNull();
  });
});
```

Note: the first test also exercises `as_suggestion` from Task 2 — write both tests now; the first stays red until Task 2, which is fine if you run them individually, or implement Tasks 1+2's handler changes in this order: this task makes the *second* test pass.

- [ ] **Step 2: Run to verify failure**

Run: `pnpm -C packages/server exec vitest run test/tools.test.ts -t "update_task status"`
Expected: FAIL (`status` not accepted by the input schema / `as_suggestion` unknown).

- [ ] **Step 3: Implement**

In `src/domain/tasks.ts`:

```ts
export type TaskStatus = 'planned' | 'in_progress' | 'done' | 'dropped' | 'carried' | 'suggested';
```

In `src/tools/update_task.ts`, extend the schema and handler:

```ts
const InputSchema = z.object({
  task_id: z.string(),
  text: z.string().optional(),
  size_estimate: z.enum(['xs', 's', 'm', 'l', 'xl']).optional(),
  category: z.string().optional(),
  energy_tag: z.enum(['morning', 'afternoon', 'whenever']).optional(),
  status: z.enum(['planned', 'in_progress']).optional(),
});
```

In `handleUpdateTask`, after the existing field patches:

```ts
  if (input.status !== undefined) {
    patch.status = input.status;

    if (existing.status === 'done') patch.doneAt = null;
  }
```

Update the tool description to: `'Updates mutable fields on a task (text, size estimate, category, energy tag, status). status accepts planned|in_progress — use it to accept a suggested task into the plan or to reopen a task that was completed by mistake (clears done_at). Completions must go through cadence_check_off.'`

- [ ] **Step 4: Run the reopen test — PASS**

Run: `pnpm -C packages/server exec vitest run test/tools.test.ts -t "reopens a done task"`
Expected: PASS. (The `as_suggestion` test still fails — Task 2 fixes it.)

- [ ] **Step 5: Type check + commit**

```bash
rtk tsc
git add packages/server/src/domain/tasks.ts packages/server/src/tools/update_task.ts packages/server/test/tools.test.ts
git commit -m "feat: suggested task status + reopen/accept via update_task"
```

### Task 2: Suggestion materialization + `as_suggestion` + stats hygiene

External suggestions today are ephemeral payload on `start_day` — the agent recites them and they vanish. Materializing them as `suggested`-status rows is what enables the sweep UX ("accept all?") and silent agent adds. Dedupe by `external_ref` is the critical detail: a Jira ticket assigned to you for a week must not spawn seven rows. Rules: if a live (planned/in_progress/done) task already exists for the ref, skip; if a stale `suggested` row exists from a prior day, re-point it to today; else insert. Suggested rows never auto-carry (rollover only touches planned/in_progress — already true) and must stay out of learning and velocity stats, or five suggested Jira tickets would read as "procrastination."

**Files:**
- Modify: `packages/server/src/tools/add_task.ts` (`as_suggestion` input)
- Modify: `packages/server/src/tools/start_day.ts` (materialization, `suggested_tasks` in result)
- Modify: `packages/server/src/patterns/extract.ts` (exclude suggested from the window query)
- Test: `packages/server/test/suggestions.test.ts` (new)

**Interfaces:**
- Consumes: `TaskStatus` incl. `'suggested'` (Task 1).
- Produces: `handleAddTask` input gains `as_suggestion?: boolean`.
- Produces: `materializeSuggestions(ctx: ToolContext, dayId: string, suggestions: ExternalSuggestion[]): Task[]` (exported from `start_day.ts` for tests).
- Produces: `StartDayResult` gains `suggested_tasks: Task[]`.

- [ ] **Step 1: Write the failing tests** (`test/suggestions.test.ts`)

```ts
import { describe, expect, it, beforeEach } from 'vitest';

import { makeTestEnv, type TestEnv } from './helpers.js';
import { handleStartDay, materializeSuggestions, type ExternalSuggestion } from '../src/tools/start_day.js';
import { handleAddTask } from '../src/tools/add_task.js';
import { handleCheckOff } from '../src/tools/check_off.js';
import { handleUpdateTask } from '../src/tools/update_task.js';
import { ensureDay } from '../src/domain/days.js';
import { daysAgo, todayInTz } from '../src/domain/time.js';

let env: TestEnv;

beforeEach(() => {
  env = makeTestEnv('UTC');
});

const jiraSuggestion = (key: string): ExternalSuggestion => ({
  source: 'jira',
  external_ref: key,
  text: `Fix ${key}`,
  meta: { key, title: `Fix ${key}`, priority: 'High', status: 'To Do' },
});

describe('materializeSuggestions', () => {
  it('inserts suggested tasks with source-derived category', async () => {
    const result = await handleStartDay(env, {});
    const day = ensureDay(env.userId, result.date);

    const created = materializeSuggestions(env, day.id, [jiraSuggestion('VWAM-1')]);

    expect(created).toHaveLength(1);
    expect(created[0]!.status).toBe('suggested');
    expect(created[0]!.category).toBe('code');
    expect(created[0]!.externalRef).toBe('VWAM-1');
  });

  it('does not duplicate: skips refs with a live task, re-points stale suggested rows', async () => {
    const today = todayInTz(env.tz);
    const yesterday = daysAgo(today, 1);
    const yDay = ensureDay(env.userId, yesterday);
    const tDay = ensureDay(env.userId, today);

    const stale = materializeSuggestions(env, yDay.id, [jiraSuggestion('VWAM-2')]);
    const again = materializeSuggestions(env, tDay.id, [jiraSuggestion('VWAM-2')]);

    expect(again).toHaveLength(1);
    expect(again[0]!.id).toBe(stale[0]!.id);
    expect(again[0]!.dayId).toBe(tDay.id);

    handleUpdateTask(env, { task_id: stale[0]!.id, status: 'planned' });

    const afterAccept = materializeSuggestions(env, tDay.id, [jiraSuggestion('VWAM-2')]);

    expect(afterAccept).toHaveLength(0);
  });
});

describe('add_task as_suggestion', () => {
  it('creates a suggested-status task', async () => {
    await handleStartDay(env, {});

    const t = handleAddTask(env, { text: 'maybe do this', as_suggestion: true });

    expect(t!.status).toBe('suggested');
  });
});
```

- [ ] **Step 2: Run to verify failure**

Run: `pnpm -C packages/server exec vitest run test/suggestions.test.ts`
Expected: FAIL (`materializeSuggestions` not exported).

- [ ] **Step 3: Implement `as_suggestion`** in `src/tools/add_task.ts`

Add to `InputSchema`: `as_suggestion: z.boolean().optional(),` and to the insert values: `status: input.as_suggestion ? 'suggested' : 'planned',`. Update the description: `"Adds a new task to today's plan. Pass as_suggestion=true to record it as a non-committal suggestion instead (the user accepts it later via cadence_update_task status='planned'). Returns the created Task row."`

- [ ] **Step 4: Implement materialization** in `src/tools/start_day.ts`

Add imports: `newId` from `../domain/ids.js`, `getTaskById` from `../domain/tasks.js`.

```ts
const CATEGORY_BY_SOURCE: Record<ExternalSuggestion['source'], string> = {
  github: 'review',
  jira: 'code',
};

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
```

In `handleStartDay`, after `const external = await gatherExternalSuggestions();` add:

```ts
  const suggestedTasks = materializeSuggestions(ctx, day.id, external.suggestions);
```

Add `suggested_tasks: Task[];` to `StartDayResult` and `suggested_tasks: suggestedTasks,` to the return.

- [ ] **Step 5: Keep suggested out of learning** in `src/patterns/extract.ts`

Add `ne` to the drizzle import and extend the window query's `where`:

```ts
    .where(and(eq(tasks.userId, input.userId), gte(days.date, since), ne(tasks.status, 'suggested')))
```

(`get_velocity`'s `statusBucket` already returns `null` for unknown statuses, so suggested rows are excluded there for free.)

- [ ] **Step 6: Run tests — PASS, full suite green**

Run: `pnpm -C packages/server test`
Expected: all pass, including Task 1's `as_suggestion` test.

- [ ] **Step 7: Type check + commit**

```bash
rtk tsc
git add -A packages/server
git commit -m "feat: materialize external suggestions as suggested-status tasks"
```

### Task 3: Evidence reconciliation core (`domain/evidence.ts`)

This is the heart of apply-with-undo: the server proves a task is done and marks it, instead of asking. The core is a pure-ish function with **injectable checkers** — a checker takes the external refs for one source and returns findings. That boundary is what makes this testable without network and lets the brief, `start_day`, and the wrap-up flow share one implementation. Every auto-completion records a `completion` signal carrying full provenance (`auto: true`, source, ref, human-readable summary) so a wrong call is inspectable, and reversible via Task 1's reopen.

A checker that throws or times out is skipped silently — evidence is opportunistic, never blocking.

**Files:**
- Create: `packages/server/src/domain/evidence.ts`
- Test: `packages/server/test/evidence.test.ts` (new)

**Interfaces:**
- Consumes: `tasksForDay`, `getTaskById` (`domain/tasks.ts`), `recordSignal` (`domain/signals.ts`), `ToolContext`.
- Produces:
  - `type EvidenceFinding = { ref: string; done: boolean; summary: string }`
  - `type EvidenceChecker = (refs: string[]) => Promise<Map<string, EvidenceFinding>>`
  - `type EvidenceCheckers = { jira?: EvidenceChecker; github?: EvidenceChecker }`
  - `type AutoCompletion = { task: Task; evidence_source: 'jira' | 'github'; evidence_ref: string; evidence_summary: string }`
  - `reconcileEvidence(ctx: ToolContext, dayId: string, checkers: EvidenceCheckers): Promise<AutoCompletion[]>`

- [ ] **Step 1: Write the failing tests** (`test/evidence.test.ts`)

```ts
import { describe, expect, it, beforeEach } from 'vitest';
import { eq } from 'drizzle-orm';

import { makeTestEnv, type TestEnv } from './helpers.js';
import { reconcileEvidence, type EvidenceChecker, type EvidenceFinding } from '../src/domain/evidence.js';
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
```

- [ ] **Step 2: Run to verify failure**

Run: `pnpm -C packages/server exec vitest run test/evidence.test.ts`
Expected: FAIL (module not found).

- [ ] **Step 3: Implement** `src/domain/evidence.ts`

```ts
import { eq } from 'drizzle-orm';
import { getDb } from '../db/client.js';
import { tasks } from '../db/schema.js';
import type { ToolContext } from '../tools/registry.js';
import { recordSignal } from './signals.js';
import { getTaskById, tasksForDay, type Task } from './tasks.js';
import { nowIso } from './time.js';

export type EvidenceFinding = { ref: string; done: boolean; summary: string };

export type EvidenceChecker = (refs: string[]) => Promise<Map<string, EvidenceFinding>>;

export type EvidenceCheckers = { jira?: EvidenceChecker; github?: EvidenceChecker };

export type AutoCompletion = {
  task: Task;
  evidence_source: 'jira' | 'github';
  evidence_ref: string;
  evidence_summary: string;
};

function autoCheckOff(taskId: string, source: 'jira' | 'github', finding: EvidenceFinding): void {
  const existing = getTaskById(taskId);

  if (!existing) return;

  getDb()
    .update(tasks)
    .set({ status: 'done', doneAt: nowIso() })
    .where(eq(tasks.id, taskId))
    .run();

  recordSignal(taskId, 'completion', {
    auto: true,
    evidence_source: source,
    evidence_ref: finding.ref,
    evidence_summary: finding.summary,
    size_actual: existing.sizeActual ?? null,
    on_time: true,
    retroactive: false,
  });
}

/**
 * Checks open (planned/in_progress) tasks on `dayId` that carry an
 * external_ref against their source of truth, and auto-completes any the
 * source says are done. Checkers are injectable; a missing, throwing, or
 * timed-out checker means that source is silently skipped — evidence is
 * opportunistic, never blocking.
 */
export async function reconcileEvidence(
  ctx: ToolContext,
  dayId: string,
  checkers: EvidenceCheckers,
): Promise<AutoCompletion[]> {
  const open = tasksForDay(dayId).filter(
    (t) => (t.status === 'planned' || t.status === 'in_progress') && t.externalRef !== null,
  );

  const sources: Array<['jira' | 'github', EvidenceChecker | undefined]> = [
    ['jira', checkers.jira],
    ['github', checkers.github],
  ];

  const perSource = await Promise.all(
    sources.map(async ([source, checker]): Promise<AutoCompletion[]> => {
      const candidates = open.filter((t) => t.source === source);

      if (!checker || candidates.length === 0) return [];

      let findings: Map<string, EvidenceFinding>;

      try {
        findings = await checker(candidates.map((t) => t.externalRef!));
      } catch {
        return [];
      }

      return candidates.flatMap((t) => {
        const finding = findings.get(t.externalRef!);

        if (!finding?.done) return [];

        autoCheckOff(t.id, source, finding);

        return [{
          task: getTaskById(t.id)!,
          evidence_source: source,
          evidence_ref: finding.ref,
          evidence_summary: finding.summary,
        }];
      });
    }),
  );

  return perSource.flat();
}
```

- [ ] **Step 4: Run tests — PASS**

Run: `pnpm -C packages/server exec vitest run test/evidence.test.ts`
Expected: PASS (3/3).

- [ ] **Step 5: Type check + commit**

```bash
rtk tsc
git add packages/server/src/domain/evidence.ts packages/server/test/evidence.test.ts
git commit -m "feat: evidence reconciliation core with injectable checkers"
```

### Task 4: Default checkers + wiring into `start_day` + `cadence_reconcile_evidence` tool

Now the real checkers: Jira via one batched JQL (`key in (...)`, `fields=status`, done = `statusCategory.key === 'done'`) reusing `getJiraConfig()`, and GitHub via `gh pr view <url> --json state,title` (merged/closed ⇒ done — if the PR is merged, a review task is moot either way). Both are hard-timeboxed at 2500ms. `defaultCheckers()` returns `undefined` per unconfigured source, which composes with Task 3's skip behavior — and, crucially, with `makeTestEnv()`'s neutralization, so every existing `handleStartDay` test keeps passing with zero changes.

Wiring evidence into `handleStartDay` (rather than only the brief) means the MCP path benefits too, and auto-carried tasks get resolved the moment the day starts — the exact scenario the 0.6.0 snippet handled with a multi-question interrogation. The standalone tool exists so the wrap-up flow can reconcile before asking the user about leftovers.

**Files:**
- Create: `packages/server/src/domain/evidence_sources.ts`
- Create: `packages/server/src/tools/reconcile_evidence.ts`
- Modify: `packages/server/src/tools/start_day.ts` (call evidence, add `auto_completed` to result, add default `checkers` param)
- Modify: `packages/server/src/tools/index.ts` (register new tool)
- Test: `packages/server/test/evidence.test.ts` (extend), `packages/server/test/safety.test.ts` (one assertion)

**Interfaces:**
- Consumes: `EvidenceCheckers`, `reconcileEvidence`, `AutoCompletion` (Task 3); `getJiraConfig` (`user_config.ts`); `checkGithubConfig` (`get_github_review_requests.ts`).
- Produces: `defaultCheckers(): EvidenceCheckers`; `EVIDENCE_TIMEOUT_MS = 2500`.
- Produces: `handleStartDay(ctx, input, checkers: EvidenceCheckers = defaultCheckers())`; `StartDayResult` gains `auto_completed: AutoCompletion[]`.
- Produces: MCP tool `cadence_reconcile_evidence` (no input) → `{ auto_completed: AutoCompletion[] }` via `handleReconcileEvidence(ctx, checkers = defaultCheckers())`.

- [ ] **Step 1: Write the failing tests**

Append to `test/evidence.test.ts`:

```ts
import { defaultCheckers } from '../src/domain/evidence_sources.js';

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
```

In `test/safety.test.ts`, the `start_day idempotency` test result now includes `auto_completed` — add one line to that test: `expect(a.auto_completed).toEqual([]);`

- [ ] **Step 2: Run to verify failure**

Run: `pnpm -C packages/server exec vitest run test/evidence.test.ts`
Expected: FAIL (evidence_sources module missing; `auto_completed` undefined).

- [ ] **Step 3: Implement** `src/domain/evidence_sources.ts`

```ts
import { spawnSync } from 'node:child_process';
import { getJiraConfig } from '../user_config.js';
import { checkGithubConfig } from '../tools/get_github_review_requests.js';
import type { EvidenceChecker, EvidenceCheckers, EvidenceFinding } from './evidence.js';

export const EVIDENCE_TIMEOUT_MS = 2500;

type JiraStatusRow = {
  key: string;
  fields: { status: { name: string; statusCategory?: { key: string } } };
};

function jiraChecker(): EvidenceChecker | undefined {
  const { config } = getJiraConfig();

  if (!config) return undefined;

  return async (refs: string[]) => {
    const auth = Buffer.from(`${config.email}:${config.token}`).toString('base64');
    const jql = `key in (${refs.join(',')})`;
    const url =
      `${config.baseUrl}/rest/api/3/search/jql` +
      `?jql=${encodeURIComponent(jql)}&fields=status&maxResults=${refs.length}`;

    const response = await fetch(url, {
      headers: { Authorization: `Basic ${auth}`, Accept: 'application/json' },
      signal: AbortSignal.timeout(EVIDENCE_TIMEOUT_MS),
    });

    if (!response.ok) return new Map();

    const payload = (await response.json()) as { issues?: JiraStatusRow[] };

    return (payload.issues ?? []).reduce((acc, row) => {
      acc.set(row.key, {
        ref: row.key,
        done: row.fields.status.statusCategory?.key === 'done',
        summary: `Jira ${row.key} → ${row.fields.status.name}`,
      });

      return acc;
    }, new Map<string, EvidenceFinding>());
  };
}

function githubChecker(): EvidenceChecker | undefined {
  if (!checkGithubConfig().configured) return undefined;

  return async (refs: string[]) => {
    return refs.reduce((acc, url) => {
      if (!url.includes('/pull/')) return acc;

      const result = spawnSync('gh', ['pr', 'view', url, '--json', 'state,title'], {
        encoding: 'utf8',
        timeout: EVIDENCE_TIMEOUT_MS,
      });

      if (result.status !== 0) return acc;

      try {
        const parsed = JSON.parse(result.stdout) as { state: string; title: string };

        acc.set(url, {
          ref: url,
          done: parsed.state === 'MERGED' || parsed.state === 'CLOSED',
          summary: `PR ${parsed.state.toLowerCase()}: ${parsed.title}`,
        });
      } catch {
        // non-JSON output — skip this ref
      }

      return acc;
    }, new Map<string, EvidenceFinding>());
  };
}

export function defaultCheckers(): EvidenceCheckers {
  return { jira: jiraChecker(), github: githubChecker() };
}
```

- [ ] **Step 4: Wire into `handleStartDay`** (`src/tools/start_day.ts`)

Signature: `export async function handleStartDay(ctx: ToolContext, input: Input, checkers: EvidenceCheckers = defaultCheckers()): Promise<StartDayResult>`.

After the `startedAt` stamp and **before** `todaysTasks` is read (so completions are reflected in every downstream bucket):

```ts
  const autoCompleted = await reconcileEvidence(ctx, day.id, checkers);
```

Add `auto_completed: AutoCompletion[];` to `StartDayResult` and `auto_completed: autoCompleted,` to the return. Update the tool description to mention: `'…Auto-completes open tasks whose Jira issue / GitHub PR is already done (see auto_completed in the result — mention these to the user in one line, do not ask for confirmation).'`

- [ ] **Step 5: Implement the tool** `src/tools/reconcile_evidence.ts`

```ts
import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { wrap, toolRegistrars, type ToolContext } from './registry.js';
import { ensureDay } from '../domain/days.js';
import { reconcileEvidence, type AutoCompletion, type EvidenceCheckers } from '../domain/evidence.js';
import { defaultCheckers } from '../domain/evidence_sources.js';
import { todayInTz } from '../domain/time.js';

const InputSchema = z.object({});

type Input = z.infer<typeof InputSchema>;

export async function handleReconcileEvidence(
  ctx: ToolContext,
  checkers: EvidenceCheckers = defaultCheckers(),
): Promise<{ auto_completed: AutoCompletion[] }> {
  const day = ensureDay(ctx.userId, todayInTz(ctx.tz));

  const auto_completed = await reconcileEvidence(ctx, day.id, checkers);

  return { auto_completed };
}

export const register = (server: McpServer, ctx: ToolContext): void => {
  server.registerTool(
    'cadence_reconcile_evidence',
    {
      description:
        "Checks today's open tasks with an external_ref against Jira/GitHub and auto-completes any whose source says they're done, recording provenance. Call before end-of-day wrap-up, or when the user asks to sync. Mention completions in one line; never ask permission first.",
      inputSchema: InputSchema,
    },
    async (_input: Input) => wrap(await handleReconcileEvidence(ctx)),
  );
};

toolRegistrars.push(register);
```

Add the import to `src/tools/index.ts` alongside the existing tool imports: `import './reconcile_evidence.js';` (match the file's existing import style exactly — open it first).

- [ ] **Step 6: Full suite — PASS**

Run: `pnpm -C packages/server test`
Expected: all pass, including untouched `safety.test.ts` cases (defaultCheckers is inert in tests).

- [ ] **Step 7: Type check + commit**

```bash
rtk tsc
git add -A packages/server
git commit -m "feat: jira/github evidence checkers wired into start_day + reconcile tool"
```

### Task 5: `cadence-mcp brief` CLI

The brief is the piece that kills the politeness dependency: a hook runs it at session start, so the model *always* sees the plan without deciding to look. It reuses `handleStartDay` verbatim — one lifecycle code path — then formats a compact block. Formatting is a pure function over a `BriefData` value so it's trivially testable; the CLI shell around it is glue. Two hard requirements: exit 0 no matter what (a crash here breaks every session start), and fast (network already timeboxed by Task 4; also add the missing timeout to `handleGetJiraAssigned`, which currently has none and would hang the brief on a bad network).

Bootstrapping (migrate → initDb → ensure user) currently lives inline in `runServer` — extract it to `src/runtime.ts` so the brief and the server share it.

**Files:**
- Create: `packages/server/src/runtime.ts`
- Create: `packages/server/src/cli/brief_format.ts`
- Create: `packages/server/src/cli/brief.ts`
- Modify: `packages/server/src/server.ts` (use `initRuntime`)
- Modify: `packages/server/src/index.ts` (dispatch `brief`, help text)
- Modify: `packages/server/src/tools/get_jira_assigned.ts` (add `AbortSignal.timeout(2500)` to the fetch)
- Test: `packages/server/test/brief_format.test.ts` (new)

**Interfaces:**
- Consumes: `handleStartDay` (Task 4 signature), `tasksForDay`, `ensureDay`, `AutoCompletion`, `NudgeLevel`.
- Produces: `initRuntime(): ToolContext` — mkdir + migrate + initDb + bootstrap single user, returns `{ tz, userId }`.
- Produces: `type BriefData = { date: string; tasks: Task[]; suggested: Task[]; autoCompleted: AutoCompletion[]; needsAttention: Task[]; nudgeLevel: NudgeLevel }` and `formatBrief(data: BriefData): string` (returns `''` when there is nothing to say). Tasks 9 and 10 will each add one field to `BriefData` — noted there.
- Produces: `runBrief(): Promise<void>`; CLI verb `cadence-mcp brief`.

- [ ] **Step 1: Write the failing tests** (`test/brief_format.test.ts`)

```ts
import { describe, expect, it } from 'vitest';

import { formatBrief, type BriefData } from '../src/cli/brief_format.js';
import type { Task } from '../src/domain/tasks.js';

const task = (over: Partial<Task>): Task => ({
  id: 't1',
  userId: 'u1',
  dayId: 'd1',
  originDayId: 'd1',
  source: 'user',
  externalRef: null,
  text: 'a task',
  sizeEstimate: null,
  sizeActual: null,
  category: null,
  energyTag: null,
  status: 'planned',
  carryCount: 0,
  carryReasons: '[]',
  doneAt: null,
  createdAt: '2026-07-08T09:00:00Z',
  ...over,
});

const base: BriefData = {
  date: '2026-07-08',
  tasks: [],
  suggested: [],
  autoCompleted: [],
  needsAttention: [],
  nudgeLevel: 'medium',
};

describe('formatBrief', () => {
  it('returns empty string when there is nothing to say', () => {
    expect(formatBrief(base)).toBe('');
  });

  it('renders plan, auto-completions, decisions, and suggestions', () => {
    const done = task({ id: 't2', text: 'fix 502', source: 'jira', externalRef: 'VWAM-593', status: 'done' });

    const out = formatBrief({
      ...base,
      tasks: [task({ text: 'follow up with Matt', source: 'jira', externalRef: 'VWAM-615' }), done],
      suggested: [task({ id: 't3', text: 'VWAM-620 spike', status: 'suggested', source: 'jira', externalRef: 'VWAM-620' })],
      autoCompleted: [{ task: done, evidence_source: 'jira', evidence_ref: 'VWAM-593', evidence_summary: 'Jira VWAM-593 → Done' }],
      needsAttention: [task({ id: 't4', text: 'prep 1:1', carryCount: 1 })],
    });

    expect(out).toContain('<cadence-brief date="2026-07-08" nudge="medium">');
    expect(out).toContain('- [ ] follow up with Matt (jira:VWAM-615) — id t1');
    expect(out).toContain('- [x] fix 502 (jira:VWAM-593) — id t2');
    expect(out).toContain('Auto-completed from evidence (1):');
    expect(out).toContain('Jira VWAM-593 → Done');
    expect(out).toContain('Needs a decision (1):');
    expect(out).toContain('Suggested, not planned (1):');
    expect(out).toContain('</cadence-brief>');
  });
});
```

- [ ] **Step 2: Run to verify failure**

Run: `pnpm -C packages/server exec vitest run test/brief_format.test.ts`
Expected: FAIL (module missing).

- [ ] **Step 3: Implement the formatter** `src/cli/brief_format.ts`

```ts
import type { AutoCompletion } from '../domain/evidence.js';
import type { Task } from '../domain/tasks.js';
import type { NudgeLevel } from '../user_config.js';

export type BriefData = {
  date: string;
  tasks: Task[];
  suggested: Task[];
  autoCompleted: AutoCompletion[];
  needsAttention: Task[];
  nudgeLevel: NudgeLevel;
};

const GLYPH: Record<string, string> = { planned: ' ', in_progress: '~', done: 'x' };

function taskLine(t: Task): string {
  const ref = t.externalRef ? ` (${t.source}:${t.externalRef})` : '';

  return `- [${GLYPH[t.status] ?? ' '}] ${t.text}${ref} — id ${t.id}`;
}

export function formatBrief(data: BriefData): string {
  const lines: string[] = [];

  if (data.tasks.length > 0) {
    lines.push(`Plan (${data.tasks.length}):`);
    data.tasks.forEach((t) => lines.push(taskLine(t)));
  }

  if (data.autoCompleted.length > 0) {
    lines.push(`Auto-completed from evidence (${data.autoCompleted.length}):`);
    data.autoCompleted.forEach((c) => lines.push(`- ${c.task.text} — ${c.evidence_summary}`));
  }

  if (data.needsAttention.length > 0) {
    lines.push(`Needs a decision (${data.needsAttention.length}):`);
    data.needsAttention.forEach((t) =>
      lines.push(`- ${t.text} (carried ${t.carryCount}x) — id ${t.id}`),
    );
  }

  if (data.suggested.length > 0) {
    lines.push(`Suggested, not planned (${data.suggested.length}):`);
    data.suggested.forEach((t) => lines.push(taskLine(t)));
  }

  if (lines.length === 0) return '';

  return [
    `<cadence-brief date="${data.date}" nudge="${data.nudgeLevel}">`,
    ...lines,
    '</cadence-brief>',
  ].join('\n');
}
```

- [ ] **Step 4: Extract runtime bootstrap** `src/runtime.ts`

Move `bootstrapUser` out of `server.ts` verbatim and wrap:

```ts
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { eq } from 'drizzle-orm';
import { config } from './config.js';
import { getDb, initDb } from './db/client.js';
import { runMigrations } from './db/migrate.js';
import { users } from './db/schema.js';
import { newId } from './domain/ids.js';
import type { ToolContext } from './tools/registry.js';

const SINGLE_USER_NAME = 'me';

function bootstrapUser(): string {
  const db = getDb();
  const existing = db.select().from(users).where(eq(users.name, SINGLE_USER_NAME)).get();

  if (existing) return existing.id;

  const id = newId();

  db.insert(users).values({ id, name: SINGLE_USER_NAME, timezone: config.tz }).run();

  return id;
}

/** Opens the production database and returns the single-user tool context. */
export function initRuntime(): ToolContext {
  mkdirSync(dirname(config.dbPath), { recursive: true });
  runMigrations(config.dbPath);
  initDb(config.dbPath);

  return { tz: config.tz, userId: bootstrapUser() };
}
```

Refactor `runServer` in `server.ts` to start with `const ctx = initRuntime();` and pass `ctx` to `registerAllTools(server, ctx)`, deleting the moved code.

- [ ] **Step 5: Implement the CLI** `src/cli/brief.ts`

```ts
import { handleStartDay } from '../tools/start_day.js';
import { ensureDay } from '../domain/days.js';
import { tasksForDay } from '../domain/tasks.js';
import { initRuntime } from '../runtime.js';
import { formatBrief, type BriefData } from './brief_format.js';

/**
 * Session-start entrypoint (run by the Claude Code SessionStart hook).
 * Must never exit non-zero and must never print garbage to stdout on
 * failure — stdout becomes session context.
 */
export async function runBrief(): Promise<void> {
  try {
    const ctx = initRuntime();
    const result = await handleStartDay(ctx, {});
    const day = ensureDay(ctx.userId, result.date);
    const all = tasksForDay(day.id);

    const data: BriefData = {
      date: result.date,
      tasks: all.filter((t) => t.status !== 'suggested'),
      suggested: all.filter((t) => t.status === 'suggested'),
      autoCompleted: result.auto_completed,
      needsAttention: [...result.forgotten_check_offs, ...result.carried_over],
      nudgeLevel: result.preferences.nudge_level,
    };

    const out = formatBrief(data);

    if (out) process.stdout.write(out + '\n');
  } catch (err) {
    console.error('cadence brief failed:', (err as Error).message);
  }
}
```

In `src/index.ts` add to the switch (before `install-skill`):

```ts
    case 'brief':
      await runBrief();
      return;
```

with `import { runBrief } from './cli/brief.js';`, and add to HELP: `  cadence-mcp brief               Print the session-start brief (used by the SessionStart hook).`

In `src/tools/get_jira_assigned.ts`, add to the fetch options: `signal: AbortSignal.timeout(2500),` — the brief calls `handleStartDay` on every session start and this fetch currently has no timeout.

- [ ] **Step 6: Run tests + smoke the CLI**

Run: `pnpm -C packages/server test` — expected: all pass.
Smoke (uses a scratch db so your real one is untouched):

```bash
pnpm -C packages/server build
CADENCE_DB_PATH=/tmp/cadence-brief-smoke.db node packages/server/dist/index.js brief; echo "exit=$?"
```

Expected: a `<cadence-brief …>` block (or nothing on an empty day), `exit=0`.

- [ ] **Step 7: Type check + commit**

```bash
rtk tsc
git add -A packages/server
git commit -m "feat: cadence-mcp brief CLI for SessionStart hook injection"
```

### Task 6: Hook installation + doctor check

The brief only matters if the hook exists, and asking users to hand-edit `~/.claude/settings.json` guarantees it won't. `install-skill` (the command users already run on upgrade) gains an idempotent settings merge; `doctor` gains a line so a missing hook is visible. Two safety rules: never clobber a settings file we couldn't parse (report and skip instead), and detect presence by scanning for the `cadence-mcp brief` command string so re-runs are no-ops. Matcher is `startup|clear|compact` — `compact` matters because compaction drops the earlier brief from context; re-injection restores it. No `resume` (would re-inject on every continue — noise).

**Files:**
- Create: `packages/server/src/cli/install-hooks.ts`
- Modify: `packages/server/src/cli/install-skill.ts` (call it)
- Modify: `packages/server/src/cli/doctor.ts` (hook line in registration section)
- Test: `packages/server/test/install_hooks.test.ts` (new)

**Interfaces:**
- Produces: `claudeSettingsPath(): string` — `$CADENCE_CLAUDE_SETTINGS_PATH ?? ~/.claude/settings.json` (env override is how tests avoid the real file).
- Produces: `ensureSessionStartHook(path?: string): 'added' | 'present' | 'unparseable'`.
- Produces: doctor "Session hook" line via `checkSessionStartHook(): SectionLine`.

- [ ] **Step 1: Write the failing tests** (`test/install_hooks.test.ts`)

```ts
import { describe, expect, it, beforeEach } from 'vitest';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { ensureSessionStartHook } from '../src/cli/install-hooks.js';

let settingsPath: string;

beforeEach(() => {
  settingsPath = join(mkdtempSync(join(tmpdir(), 'cadence-hooks-')), 'settings.json');
});

describe('ensureSessionStartHook', () => {
  it('creates the settings file with the brief hook', () => {
    expect(ensureSessionStartHook(settingsPath)).toBe('added');

    const parsed = JSON.parse(readFileSync(settingsPath, 'utf8'));
    const entry = parsed.hooks.SessionStart[0];

    expect(entry.matcher).toBe('startup|clear|compact');
    expect(entry.hooks[0].command).toBe('cadence-mcp brief');
  });

  it('is idempotent and preserves unrelated settings and hooks', () => {
    writeFileSync(
      settingsPath,
      JSON.stringify({
        model: 'opus',
        hooks: { SessionStart: [{ hooks: [{ type: 'command', command: 'echo hi' }] }] },
      }),
    );

    expect(ensureSessionStartHook(settingsPath)).toBe('added');
    expect(ensureSessionStartHook(settingsPath)).toBe('present');

    const parsed = JSON.parse(readFileSync(settingsPath, 'utf8'));

    expect(parsed.model).toBe('opus');
    expect(parsed.hooks.SessionStart).toHaveLength(2);
  });

  it('refuses to clobber unparseable settings', () => {
    writeFileSync(settingsPath, '{not json');

    expect(ensureSessionStartHook(settingsPath)).toBe('unparseable');
    expect(readFileSync(settingsPath, 'utf8')).toBe('{not json');
  });
});
```

- [ ] **Step 2: Run to verify failure**

Run: `pnpm -C packages/server exec vitest run test/install_hooks.test.ts`
Expected: FAIL (module missing).

- [ ] **Step 3: Implement** `src/cli/install-hooks.ts`

```ts
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { homedir } from 'node:os';

export const BRIEF_COMMAND = 'cadence-mcp brief';

type HookCommand = { type: string; command?: string; timeout?: number };
type HookEntry = { matcher?: string; hooks?: HookCommand[] };
type Settings = { hooks?: Record<string, HookEntry[]> } & Record<string, unknown>;

export function claudeSettingsPath(): string {
  return process.env.CADENCE_CLAUDE_SETTINGS_PATH ?? join(homedir(), '.claude', 'settings.json');
}

export function hasBriefHook(settings: Settings): boolean {
  const entries = settings.hooks?.SessionStart ?? [];

  return entries.some((e) => (e.hooks ?? []).some((h) => h.command?.includes(BRIEF_COMMAND)));
}

/**
 * Idempotently adds the SessionStart brief hook to Claude Code settings.
 * Never clobbers a file it cannot parse — the caller reports and moves on.
 */
export function ensureSessionStartHook(path = claudeSettingsPath()): 'added' | 'present' | 'unparseable' {
  let settings: Settings = {};

  if (existsSync(path)) {
    try {
      settings = JSON.parse(readFileSync(path, 'utf8')) as Settings;
    } catch {
      return 'unparseable';
    }
  }

  if (hasBriefHook(settings)) return 'present';

  const sessionStart = settings.hooks?.SessionStart ?? [];

  const next: Settings = {
    ...settings,
    hooks: {
      ...settings.hooks,
      SessionStart: [
        ...sessionStart,
        {
          matcher: 'startup|clear|compact',
          hooks: [{ type: 'command', command: BRIEF_COMMAND, timeout: 15 }],
        },
      ],
    },
  };

  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify(next, null, 2) + '\n');

  return 'added';
}
```

- [ ] **Step 4: Call from `installSkill`** (`src/cli/install-skill.ts`, end of the function, before the final `console.log`)

```ts
  const hookResult = ensureSessionStartHook();

  if (hookResult === 'added') {
    console.log('Cadence: installed SessionStart brief hook into Claude Code settings');
  } else if (hookResult === 'present') {
    console.log('Cadence: SessionStart brief hook already installed');
  } else {
    console.warn(
      `Cadence: could not parse ${claudeSettingsPath()} — add the SessionStart hook manually (see SETUP.md)`,
    );
  }
```

- [ ] **Step 5: Doctor line** (`src/cli/doctor.ts`)

Add (near the other registration checks), and include it in `registrationSection()`'s `lines` array:

```ts
function checkSessionStartHook(): SectionLine {
  const path = claudeSettingsPath();

  if (!existsSync(path)) {
    return { label: 'Session hook', value: 'not installed (run cadence-mcp install-skill)', ok: false };
  }

  try {
    const parsed = JSON.parse(readFileSync(path, 'utf8')) as Parameters<typeof hasBriefHook>[0];

    return hasBriefHook(parsed)
      ? { label: 'Session hook', value: `brief hook installed (${path})`, ok: true }
      : { label: 'Session hook', value: 'not installed (run cadence-mcp install-skill)', ok: false };
  } catch {
    return { label: 'Session hook', value: `unreadable JSON at ${path}`, ok: false };
  }
}
```

(Import `claudeSettingsPath` and `hasBriefHook` from `./install-hooks.js`; export `hasBriefHook` — already done above.)

- [ ] **Step 6: Run tests — PASS.** Also run the full suite: existing `install_skill.test.ts` may call `installSkill()` — if it now touches the hook path, set `CADENCE_CLAUDE_SETTINGS_PATH` to a temp file in that test's setup rather than letting it write to the real `~/.claude/settings.json`.

Run: `pnpm -C packages/server test`
Expected: all pass.

- [ ] **Step 7: Type check + commit**

```bash
rtk tsc
git add -A packages/server
git commit -m "feat: install SessionStart brief hook via install-skill + doctor check"
```

### Task 7: Skill rewrite — snippet reads the brief, apply-with-undo policy

This is where the user-visible friction actually drops. The snippet stops being operator instructions ("call get_today first, then maybe start_day, then interrogate…") and becomes a reader's guide for the injected brief, plus the new write policy. The policy flip, precisely: the agent may create **suggested** tasks and record cross-references silently; it must still get acknowledgment before making anything **planned**; evidence-based completions are stated, not asked. Keep the closing doctrine — "prefer silence over noise" — it's the correct instinct, now cheap to follow because the ceremony is gone.

**Files:**
- Modify: `packages/skill/CADENCE-CLAUDE.md` (full replacement of snippet body — keep the `<!-- BEGIN cadence -->` / `<!-- END cadence -->` markers)
- Modify: `packages/skill/PROACTIVITY.md` (digest section references the brief)
- Modify: `packages/skill/commands/cadence-plan-today.md` (suggested-sweep flow)
- Modify: `packages/skill/commands/cadence-wrap-up.md` (reconcile before asking)

- [ ] **Step 1: Replace the snippet body** in `packages/skill/CADENCE-CLAUDE.md` (between the markers) with:

```markdown
## Cadence — personal daily planner

You have access to the Cadence MCP server (tools prefixed `cadence_`). It tracks
the user's daily plan, completions, and a learned model of their work patterns.

### The session-start brief

A `<cadence-brief>` block is injected into context at session start by a hook
(it re-appears after /clear and after compaction). It already reflects lazy day
rollover, evidence-based auto-completions, and refreshed suggestions — you do
NOT need to call `cadence_get_today` or `cadence_start_day` at session start.

How to act on it:

- **Auto-completed from evidence** — already done; state it in one short line
  the first time you respond ("Cadence marked VWAM-593 done off the merged
  PR."). Never ask for confirmation. If the user says it's wrong, reopen with
  `cadence_update_task { task_id, status: 'planned' }`.
- **Needs a decision** — genuinely ambiguous carryovers/forgotten items. Fold
  them into ONE compact question (multi-select if several) the first time it's
  natural — not necessarily your first sentence. Resolve with
  `cadence_confirm_completed` / `cadence_confirm_carried` / `cadence_drop_task`.
  Never re-ask about an item the user already answered this session.
- **Suggested, not planned** — mention the count once ("3 suggestions queued —
  say the word or /cadence-plan-today"). Don't enumerate unless asked or
  planning.
- **No brief in context** (hook not installed / non-Claude-Code host): fall
  back to calling `cadence_get_today` on the first message; if the day lacks
  `started_at`, call `cadence_start_day` and treat its result as the brief.

Read `nudge` off the brief tag and follow `~/.claude/cadence/PROACTIVITY.md`
for how proactively to surface Slack/Gmail/Calendar items this session.

### Write policy — apply with undo, don't ask first

- You MAY silently: create suggested tasks
  (`cadence_add_task { as_suggestion: true, source, external_ref }`), record
  cross-references (`cadence_record_cross_reference`), and infer/update task
  metadata (category, size, energy).
- You MUST get acknowledgment before: putting a task on the plan
  (`status: 'planned'`), dropping a task, or carrying one.
- Completions: when the user says they finished something matching a planned
  task, check it off and say so briefly — a clear match needs no permission
  question. Quote the task text when the match is conceptual.
- When the user starts substantial multi-step work that isn't planned, add it
  as a suggestion silently and mention it once. Don't do this for quick
  lookups or work inside an existing task's scope.

### Metadata inference (always, silently)

When adding or accepting any task, infer and set — never ask:

- `category`: one of `code | review | comms | meeting | ops | planning | writing`
- `size_estimate`: xs | s | m | l | xl
- `energy_tag`: morning | afternoon | whenever

These feed the pattern extractor; a task without them teaches Cadence nothing.

### Composing with other MCP servers

Cadence ships no Slack/Gmail/Calendar integrations. When those MCPs are loaded:
new actionable items (a reply owed, meeting prep, "I'll get you X by Friday")
become suggested tasks with `external_ref` set to a stable id (thread URL,
event id). Items that relate to existing tasks become cross-references —
silent. Meeting load for today can be recorded with
`cadence_record_capacity { meeting_hours }` when a Calendar MCP is available.

### End of working session

"Logging off" / "calling it a day" / "wrapping up" → run
`cadence_reconcile_evidence` FIRST, then ask about only the still-open
remainder in one compact question (carry / drop / done). Draft a one-line
reflection from the day's data ("Shipped the 502 fix and both reviews; OIDC
carried again — 3rd time") and offer it for edit rather than asking an
open-ended "how was your day?". Then `cadence_end_day` with the notes.

### When NOT to act

- Never put anything on the plan without acknowledgment (suggestions are fine).
- Never volunteer patterns or velocity stats outside planning; use
  `cadence_get_patterns` / `cadence_get_velocity` when planning, when asked,
  or to ground advice.
- Don't narrate tool calls. "Marked it done" — not an explanation of Cadence.
- Never re-prompt an item the user already resolved this session.

### Slash commands

`/cadence-checkin`, `/cadence-checkoff`, `/cadence-plan-today`,
`/cadence-wrap-up`, `/cadence-setup`, `/cadence-morning` — the skill's
instructions take over; nothing special needed.

### When in doubt

Prefer silence over noise. The single fastest way to make this feature feel
broken is for it to keep interrupting the user's actual work.
```

- [ ] **Step 2: Update `packages/skill/commands/cadence-plan-today.md`** (replace body below the frontmatter):

```markdown
Interactive start-of-day planning flow.

1. Call `cadence_get_today`. The suggested-status tasks are today's inbox;
   planned/in_progress tasks are the current plan.
2. Call `cadence_get_velocity` (14-day window). If a `daily:throughput`
   pattern exists, use it to shape the conversation — e.g. "you typically
   land ~4/day" — and say so in one line while planning. This is the one
   flow where citing stats is welcome.
3. Present ONE multi-select of the suggested tasks: "Which of these go on
   today's plan?" Accept selections with
   `cadence_update_task { task_id, status: 'planned' }`; leave the rest
   suggested. If the user says "drop" for any, `cadence_drop_task`.
4. Ask once: "Anything else for today?" Add answers via `cadence_add_task`,
   inferring `category`, `size_estimate`, and `energy_tag` yourself — never
   ask for them.
5. If the resulting plan exceeds the user's typical throughput (or meeting
   load is heavy), say so in one line and offer to trim. Their call.
6. Echo the final plan as a numbered list. Keep it tight; no commentary.
```

- [ ] **Step 3: Update `packages/skill/commands/cadence-wrap-up.md`** (replace body below the frontmatter):

```markdown
Interactive end-of-day flow.

1. Call `cadence_reconcile_evidence` first — let the sources close what they
   can. Mention any auto-completions in one line.
2. Call `cadence_get_progress`. For the remaining open tasks, ask ONE compact
   question (multi-select if several): carry, drop, or actually done?
   - done → `cadence_check_off` (infer `size_actual` from context: "took
     forever" → 'l'; otherwise omit)
   - carry → `cadence_carry_over` with a one-line reason
   - drop → `cadence_drop_task` with a one-line reason
3. Draft a one-line reflection from the day's data (completions, carries,
   anything notable) and offer it: "Reflection: '…' — keep, edit, or skip?"
   Use the accepted text as `notes`.
4. Call `cadence_end_day` with `notes` (or empty if skipped).
5. If `new_patterns_recorded` is non-empty, mention the count only.
```

- [ ] **Step 4: Update `packages/skill/PROACTIVITY.md`** — in the "Start-of-day digest" section, replace the first sentence with: "On the first message of a session, the injected `<cadence-brief>` already covers plan state. If a Slack/Gmail/Calendar MCP is loaded, pull a ~24h window from each and bucket every item:" (rest of the section unchanged), and change bullet 2 to "actionable-but-untracked ('owe a reply', 'meeting needs prep') → add as suggested tasks silently (`as_suggestion: true`) and mention the count;".

- [ ] **Step 5: Verify installer round-trip**

```bash
pnpm -C packages/server test   # install_skill tests still green
```

- [ ] **Step 6: Commit**

```bash
git add packages/skill
git commit -m "feat(skill): brief-driven snippet, apply-with-undo policy, sweep-style planning"
```

---

## Phase 2 — Feed the learning

Phase 1 made state maintenance automatic; this phase makes the learned model worth having. Input starvation ends via always-inferred metadata (Task 7 already put the instruction in the snippet; Task 8 covers the tool-description layer so non-snippet hosts comply too). Then a throughput heuristic gives Cadence its first pattern computed from data that arrives automatically — and the brief gets the one stat worth volunteering: "you planned more than you ever finish."

### Task 8: Metadata inference in tool descriptions

The snippet tells Claude Code to infer metadata; tool descriptions are what every other MCP host sees. Belt and suspenders — and near-zero cost.

**Files:**
- Modify: `packages/server/src/tools/add_task.ts` (description)
- Modify: `packages/server/src/tools/update_task.ts` (description)

- [ ] **Step 1: Update `cadence_add_task`'s description** to:

`"Adds a new task to today's plan. Pass as_suggestion=true to record it as a non-committal suggestion instead (accepted later via cadence_update_task status='planned'). ALWAYS infer and pass category (one of: code|review|comms|meeting|ops|planning|writing), size_estimate, and energy_tag from the task text and any external context — do not ask the user for them. Returns the created Task row."`

- [ ] **Step 2: Update `cadence_update_task`'s description** — append: `" When accepting a suggestion, also fill in any missing category/size_estimate/energy_tag by inference."`

- [ ] **Step 3: Type check + commit**

```bash
rtk tsc && pnpm -C packages/server test
git add packages/server/src/tools/add_task.ts packages/server/src/tools/update_task.ts
git commit -m "feat: metadata-inference guidance in task tool descriptions"
```

### Task 9: Throughput — shared median, extractor heuristic, brief pace line

Median tasks-done-per-active-day is the single most useful number Cadence can learn, and it needs zero metadata — it works from day one of real usage. One shared implementation (`domain/throughput.ts`) serves both consumers: the extractor records it as a superseding `daily:throughput` velocity pattern (visible via `get_patterns`/`get_velocity`), and the brief computes it live for a deterministic pace warning — no parsing observations back out of pattern rows. Today is excluded from the window so an empty morning doesn't drag the median down. `ExtractInput` gains `tz` because median-by-local-date needs the user's timezone; `closeDay` already has `ctx` in hand.

**Files:**
- Create: `packages/server/src/domain/throughput.ts`
- Modify: `packages/server/src/patterns/extract.ts` (tz input + heuristic)
- Modify: `packages/server/src/tools/end_day.ts` (pass `tz` in `extractPatterns` call)
- Modify: `packages/server/src/cli/brief_format.ts` + `packages/server/src/cli/brief.ts` (pace line)
- Test: `packages/server/test/throughput.test.ts` (new), `packages/server/test/brief_format.test.ts` (extend)

**Interfaces:**
- Produces: `medianDailyThroughput(ctx: ToolContext, windowDays = 14): { median: number; activeDays: number } | null` — null under 5 active days.
- Produces: pattern `{ pattern_key: 'daily:throughput', pattern_kind: 'velocity' }`.
- Produces: `BriefData` gains `throughput: { median: number; activeDays: number } | null`.

- [ ] **Step 1: Write the failing tests** (`test/throughput.test.ts`)

```ts
import { describe, expect, it, beforeEach } from 'vitest';

import { makeTestEnv, type TestEnv } from './helpers.js';
import { medianDailyThroughput } from '../src/domain/throughput.js';
import { tasks } from '../src/db/schema.js';
import { ensureDay } from '../src/domain/days.js';
import { newId } from '../src/domain/ids.js';
import { daysAgo, todayInTz } from '../src/domain/time.js';

let env: TestEnv;

beforeEach(() => {
  env = makeTestEnv('UTC');
});

function seedDay(offset: number, done: number, open: number): void {
  const date = daysAgo(todayInTz(env.tz), offset);
  const day = ensureDay(env.userId, date);

  const rows = [
    ...Array.from({ length: done }, () => 'done'),
    ...Array.from({ length: open }, () => 'planned'),
  ].map((status, i) => ({
    id: newId(),
    userId: env.userId,
    dayId: day.id,
    originDayId: day.id,
    source: 'user',
    text: `t${offset}-${i}`,
    status,
  }));

  env.db.insert(tasks).values(rows).run();
}

describe('medianDailyThroughput', () => {
  it('returns null with fewer than 5 active days', () => {
    seedDay(1, 3, 0);
    seedDay(2, 2, 1);

    expect(medianDailyThroughput(env)).toBeNull();
  });

  it('computes the median done/day over active days, excluding today', () => {
    [1, 2, 3, 4, 5].forEach((offset) => seedDay(offset, offset === 3 ? 10 : 4, 1));
    seedDay(0, 0, 9); // today — must not count

    const result = medianDailyThroughput(env);

    expect(result).toEqual({ median: 4, activeDays: 5 });
  });
});
```

- [ ] **Step 2: Run to verify failure** — `pnpm -C packages/server exec vitest run test/throughput.test.ts` → FAIL (module missing).

- [ ] **Step 3: Implement** `src/domain/throughput.ts`

```ts
import { and, eq, gte, lt, ne } from 'drizzle-orm';
import { getDb } from '../db/client.js';
import { days, tasks } from '../db/schema.js';
import type { ToolContext } from '../tools/registry.js';
import { daysAgo, todayInTz } from './time.js';

const MIN_ACTIVE_DAYS = 5;

/**
 * Median tasks completed per "active day" (a day with at least one
 * non-suggested task) over the trailing window, excluding today so an
 * empty morning doesn't drag the number down. Null until there are
 * MIN_ACTIVE_DAYS of history — better no number than a wrong one.
 */
export function medianDailyThroughput(
  ctx: ToolContext,
  windowDays = 14,
): { median: number; activeDays: number } | null {
  const today = todayInTz(ctx.tz);
  const since = daysAgo(today, windowDays);

  const rows = getDb()
    .select({ status: tasks.status, date: days.date })
    .from(tasks)
    .innerJoin(days, eq(tasks.dayId, days.id))
    .where(
      and(
        eq(tasks.userId, ctx.userId),
        gte(days.date, since),
        lt(days.date, today),
        ne(tasks.status, 'suggested'),
      ),
    )
    .all();

  const byDate = rows.reduce((acc, r) => {
    const bucket = acc.get(r.date) ?? [];

    bucket.push(r.status);
    acc.set(r.date, bucket);

    return acc;
  }, new Map<string, string[]>());

  if (byDate.size < MIN_ACTIVE_DAYS) return null;

  const counts = Array.from(byDate.values())
    .map((statuses) => statuses.filter((s) => s === 'done').length)
    .sort((a, b) => a - b);

  const mid = Math.floor(counts.length / 2);
  const median =
    counts.length % 2 === 1 ? counts[mid]! : (counts[mid - 1]! + counts[mid]!) / 2;

  return { median, activeDays: byDate.size };
}
```

- [ ] **Step 4: Extractor heuristic** — in `src/patterns/extract.ts`: add `tz: string;` to `ExtractInput`; in `src/tools/end_day.ts` pass `tz: ctx.tz` at the `extractPatterns` call site in `closeDay`. At the end of `extractPatterns`, append:

```ts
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
```

and include `...throughputPatterns` in the returned array. Add a test in `throughput.test.ts` asserting `extractPatterns({ userId: env.userId, tz: env.tz, dayId, existingPatterns: [] })` includes a `daily:throughput` entry after seeding 5 active days (reuse `seedDay`; get a `dayId` from `ensureDay(env.userId, todayInTz(env.tz))`).

- [ ] **Step 5: Pace line in the brief** — add `throughput: { median: number; activeDays: number } | null;` to `BriefData`; in `formatBrief`, before the empty-check:

```ts
  const open = data.tasks.filter((t) => t.status === 'planned' || t.status === 'in_progress');

  if (data.throughput && open.length > Math.round(data.throughput.median)) {
    lines.push(
      `Pace: ${open.length} open vs your median ${data.throughput.median} done/day — consider trimming or resequencing.`,
    );
  }
```

In `runBrief`, populate `throughput: medianDailyThroughput(ctx),`. Update `brief_format.test.ts`'s `base` fixture with `throughput: null` and add a test: 5 open tasks + `throughput: { median: 2, activeDays: 10 }` → output contains `'Pace: 5 open vs your median 2 done/day'`.

- [ ] **Step 6: Full suite + type check + commit**

```bash
pnpm -C packages/server test && rtk tsc
git add -A packages/server
git commit -m "feat: daily throughput pattern + pace warning in brief"
```

---

## Phase 3 — Calendar capacity + morning routine

The plan should reflect the day's actual shape. Meetings are the dominant capacity signal and the data arrives automatically from any Calendar MCP — Cadence just needs a place to put the number (Task 10) and a headless flow that writes it before the user sits down (Task 11). Task 12 is prompt-only: reflections get drafted, not requested.

### Task 10: Capacity columns + `cadence_record_capacity` + brief line

First (and only) schema migration of this release: `days.meeting_hours` (real) + `days.capacity_note` (text), both nullable so history is unaffected. The tool is a plain upsert onto the day row. The brief prints the number when present — the model and the user both see "4h of meetings" next to "7 open tasks" and can draw the obvious conclusion; we deliberately do not build a capacity formula yet (YAGNI until real usage shows the shape).

**Files:**
- Modify: `packages/server/src/db/schema.ts` (two columns on `days`)
- Create: migration via `pnpm -C packages/server generate` (drizzle-kit; commit the generated `src/db/migrations/0001_*.sql` + meta)
- Create: `packages/server/src/tools/record_capacity.ts`
- Modify: `packages/server/src/tools/index.ts` (register)
- Modify: `packages/server/src/cli/brief_format.ts` + `brief.ts` (meetings line)
- Test: `packages/server/test/capacity.test.ts` (new), `brief_format.test.ts` (extend)

**Interfaces:**
- Produces: `days.meetingHours: number | null`, `days.capacityNote: string | null`.
- Produces: MCP tool `cadence_record_capacity` `{ date?: string, meeting_hours: number (0–24), note?: string }` → updated day row, via `handleRecordCapacity(ctx, input)`.
- Produces: `BriefData` gains `meetingHours: number | null`.

- [ ] **Step 1: Write the failing test** (`test/capacity.test.ts`)

```ts
import { describe, expect, it, beforeEach } from 'vitest';

import { makeTestEnv, type TestEnv } from './helpers.js';
import { handleRecordCapacity } from '../src/tools/record_capacity.js';
import { handleStartDay } from '../src/tools/start_day.js';

let env: TestEnv;

beforeEach(() => {
  env = makeTestEnv('UTC');
});

describe('record_capacity', () => {
  it('stores meeting hours on the day row', async () => {
    await handleStartDay(env, {});

    const day = handleRecordCapacity(env, { meeting_hours: 3.5, note: '1:1s stacked pm' });

    expect(day?.meetingHours).toBe(3.5);
    expect(day?.capacityNote).toBe('1:1s stacked pm');
  });
});
```

- [ ] **Step 2: Schema + migration**

Add to the `days` table in `src/db/schema.ts` (after `reflectionNotes`):

```ts
  meetingHours: real('meeting_hours'),
  capacityNote: text('capacity_note'),
```

Run: `pnpm -C packages/server db:generate` — verify a new `0001_*.sql` appears containing the two `ALTER TABLE` statements, and commit it together with `migrations/meta` changes.

- [ ] **Step 3: Implement the tool** `src/tools/record_capacity.ts`

```ts
import { z } from 'zod';
import { eq } from 'drizzle-orm';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { wrap, toolRegistrars, type ToolContext } from './registry.js';
import { getDb } from '../db/client.js';
import { days } from '../db/schema.js';
import { ensureDay, getDayByDate } from '../domain/days.js';
import { todayInTz } from '../domain/time.js';

const InputSchema = z.object({
  date: z.string().optional(),
  meeting_hours: z.number().min(0).max(24),
  note: z.string().optional(),
});

type Input = z.infer<typeof InputSchema>;

export function handleRecordCapacity(ctx: ToolContext, input: Input) {
  const date = input.date ?? todayInTz(ctx.tz);
  const day = ensureDay(ctx.userId, date);

  getDb()
    .update(days)
    .set({ meetingHours: input.meeting_hours, capacityNote: input.note ?? null })
    .where(eq(days.id, day.id))
    .run();

  return getDayByDate(ctx.userId, date);
}

export const register = (server: McpServer, ctx: ToolContext): void => {
  server.registerTool(
    'cadence_record_capacity',
    {
      description:
        "Records the day's meeting load (hours) and an optional note on the day row, typically computed from a Calendar MCP. Defaults to today. Overwrites any previous value for that day.",
      inputSchema: InputSchema,
    },
    async (input) => wrap(handleRecordCapacity(ctx, input)),
  );
};

toolRegistrars.push(register);
```

Register in `src/tools/index.ts` (match existing import style).

- [ ] **Step 4: Brief line** — add `meetingHours: number | null;` to `BriefData`; in `formatBrief`, after the suggested section:

```ts
  if (data.meetingHours !== null && data.meetingHours > 0) {
    lines.push(`Meetings today: ${data.meetingHours}h.`);
  }
```

In `runBrief`, populate `meetingHours: day.meetingHours ?? null,`. Update `brief_format.test.ts`'s `base` fixture (`meetingHours: null`) and add an assertion that `meetingHours: 3.5` renders `'Meetings today: 3.5h.'`.

- [ ] **Step 5: Full suite + type check + commit**

```bash
pnpm -C packages/server test && rtk tsc
git add -A packages/server
git commit -m "feat: day capacity (meeting hours) + record_capacity tool + brief line"
```

### Task 11: `/cadence-morning` command + scheduling docs

The morning routine is where the "assistant, not form" feel lands: by the time the user sits down, evidence is reconciled, capacity is recorded, commitments from Slack/Gmail are queued as suggestions, and the session brief reflects all of it. Architecturally it's just a slash command that composes existing tools — which means it also works interactively — plus documentation for running it headless on a schedule. We ship docs, not a scheduler CLI: launchd/cron/`claude` scheduled agents all work and the platform matrix isn't worth owning yet. Known caveat to state in the docs: claude.ai-hosted connectors (Gmail/Calendar/Slack) authenticate interactively and may be unavailable headless — locally-configured MCP servers are reliable; the command degrades gracefully either way.

**Files:**
- Create: `packages/skill/commands/cadence-morning.md`
- Modify: `SETUP.md` (scheduling section)

- [ ] **Step 1: Create `packages/skill/commands/cadence-morning.md`**

```markdown
---
description: Cadence — headless-safe morning sweep (evidence, capacity, commitments, digest)
allowed-tools: mcp__cadence__*
---

Morning sweep. Designed to run headless (`claude -p "/cadence-morning"`) but
works interactively too. Never ask questions — this flow must complete
unattended. Skip any step whose MCP/source is unavailable; note the skip in
the digest instead of failing.

1. Call `cadence_get_today` (this rolls the day over and reconciles Jira/
   GitHub evidence server-side).
2. Call `cadence_reconcile_evidence` and note any auto-completions.
3. **Capacity** — if a Calendar MCP is loaded: list today's events, sum the
   hours of real meetings (skip all-day/declined/focus blocks), and call
   `cadence_record_capacity { meeting_hours, note }` with a one-line note
   ("standup, 2x 1:1, design review").
4. **Commitments** — if Slack and/or Gmail MCPs are loaded: scan the last
   24h of mentions/DMs/sent mail for commitments the user MADE ("I'll get
   you X by Y", "will review today") and replies the user OWES. For each,
   `cadence_add_task { as_suggestion: true, source: 'slack'|'agent-suggested',
   external_ref: <thread/message id>, text: <one line> }` — dedupe against
   existing tasks by external_ref (skip if `cadence_search_tasks` finds it).
   Infer category/size_estimate/energy_tag; never ask.
5. **Cross-references** — for scanned items that mention an EXISTING task
   (Jira key, exact title, clear conceptual link), call
   `cadence_record_cross_reference { task_id, source, ref, snippet, confidence }`.
6. Finish with a compact digest (this is the headless log output AND the
   interactive reply): date, plan size, meeting hours, auto-completions,
   new suggestions (count + one-line each), skipped sources.
```

- [ ] **Step 2: Add a "Morning routine (optional)" section to `SETUP.md`**

```markdown
## Morning routine (optional)

Run the morning sweep before you sit down, so your first session's brief is
already reconciled and capacity-aware:

```bash
claude -p "/cadence-morning"
```

Schedule it (macOS example — cron works too; weekdays at 8:00):

```bash
crontab -e
# 0 8 * * 1-5  /opt/homebrew/bin/claude -p "/cadence-morning" >> ~/.cadence/morning.log 2>&1
```

Notes:
- The Cadence MCP server (stdio) always works headless. Hosted connectors
  (Gmail / Google Calendar / Slack via claude.ai) authenticate interactively
  and may be unavailable in a headless run — the sweep skips missing sources
  and says so in its digest. Locally-configured MCP servers for those sources
  work headless.
- The sweep is idempotent: suggestions are deduped by `external_ref`, and day
  rollover/evidence reconciliation are safe to repeat.
```

- [ ] **Step 3: Commit**

```bash
git add packages/skill/commands/cadence-morning.md SETUP.md
git commit -m "feat(skill): /cadence-morning headless sweep + scheduling docs"
```

### Task 12: Reflection auto-draft on rollover

Task 7 already rewrote the wrap-up flow to draft reflections. The remaining gap: yesterday closed automatically overnight (lazy rollover) and has no reflection. The snippet's rollover handling should draft from data, not ask an open question.

**Files:**
- Modify: `packages/skill/CADENCE-CLAUDE.md`

- [ ] **Step 1: Add to the snippet's brief-reading section** (after the "Needs a decision" bullet):

```markdown
- **Yesterday auto-closed without a reflection** — if the brief shows
  auto-completions or carried items implying an overnight rollover, draft a
  one-line reflection for yesterday from what you can see ("Landed VWAM-593
  and both reviews; OIDC migration carried to today") and offer it ONCE:
  "keep, edit, or skip?" On keep/edit, call
  `cadence_set_reflection { date: <yesterday>, notes }`. On skip or no
  response, drop it — never mention it again this session.
```

- [ ] **Step 2: Commit**

```bash
git add packages/skill/CADENCE-CLAUDE.md
git commit -m "feat(skill): auto-drafted reflection for auto-closed days"
```

---

### Task 13: Version bump, changelog, README

- [ ] **Step 1: Bump `packages/server/package.json`** `"version"` from `0.6.0` to `0.7.0`.

- [ ] **Step 2: Add a `## 0.7.0` entry at the top of `CHANGELOG.md`** (match the file's existing entry format — read it first):

```markdown
## 0.7.0 — event-driven Cadence

The politeness release. Cadence no longer depends on the session model
remembering it exists.

- **SessionStart brief**: `cadence-mcp brief` prints a compact plan block;
  `install-skill` now installs a Claude Code SessionStart hook
  (startup|clear|compact) that injects it into every session. `doctor`
  verifies the hook.
- **Evidence auto-completion**: open tasks with a Jira/GitHub `external_ref`
  are checked against their source (batched JQL / `gh pr view`, 2.5s
  timeboxes) at day start and via the new `cadence_reconcile_evidence` tool;
  done-at-the-source ⇒ checked off with a provenance signal. Undo via
  `cadence_update_task { status: 'planned' }` (clears `done_at`).
- **Suggested tasks**: external suggestions materialize as `suggested`-status
  rows (deduped by `external_ref`); agents may suggest silently, the plan
  stays acknowledgment-gated. Suggested rows are excluded from stats.
- **Learning, fed**: agents always infer category/size/energy; new
  `daily:throughput` pattern; the brief warns when the plan outpaces the
  user's median.
- **Capacity**: `days.meeting_hours` + `cadence_record_capacity` (migration
  0001); meeting load shows in the brief.
- **Morning routine**: `/cadence-morning` headless sweep (evidence, capacity,
  Slack/Gmail commitments → suggestions, cross-refs) + cron/launchd recipe in
  SETUP.md.
- **Skill rewrite**: snippet now reads the injected brief instead of
  orchestrating start-of-day; one compact decision question max; reflections
  are drafted, not requested.
```

- [ ] **Step 3: Update `README.md`** — in the feature/how-it-works section, replace the description of the CLAUDE.md-snippet flow with a short paragraph: Cadence installs a SessionStart hook that injects a daily brief (plan, evidence-based auto-completions, suggestions) into every Claude Code session; the snippet teaches the model to read it; evidence reconciliation auto-completes tasks whose Jira issue or GitHub PR is already done. Mention `/cadence-morning` in the commands list. Keep edits surgical — read the section first and match its voice.

- [ ] **Step 4: Full suite, type check, commit**

```bash
pnpm -C packages/server test && rtk tsc
git add -A
git commit -m "chore: bump to 0.7.0 with CHANGELOG entry"
```

---

## Rollout (post-merge, not part of this plan)

1. `npm publish` from `packages/server` (NOT repo root — the 0.6.0 EPRIVATE lesson).
2. Tag `v0.7.0`.
3. `cadence-mcp install-skill` locally; verify with `cadence-mcp doctor` (hook line green).
4. Open a new Claude Code session → confirm the `<cadence-brief>` block appears.
5. Optionally add the cron entry from SETUP.md.

## Verification sweep (end of each phase)

- Phase 1: fresh scratch db (`CADENCE_DB_PATH=/tmp/x.db`), add a jira task with a real key you own, run `node packages/server/dist/index.js brief` twice — first run may auto-complete it if the issue is Done; second run must be a quiet no-op apart from the plan block. Session start in a test project shows the brief.
- Phase 2: `/cadence-plan-today` cites throughput once ≥5 active days exist (seed if needed).
- Phase 3: `claude -p "/cadence-morning"` completes unattended and its digest lists skipped sources when connectors are absent.
