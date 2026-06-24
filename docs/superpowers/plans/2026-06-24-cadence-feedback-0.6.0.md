# Cadence Feedback Round (0.6.0) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship four feedback items — Jira active-sprint filter, lazy automatic day rollover, select-all-that-apply status picker, and tunable proactive nudges — in one backward-compatible 0.6.0 release.

**Architecture:** Server-side work (Tasks 1–7) is additive TypeScript on the existing stdio MCP server: a new config field + JQL clause, a new `domain/rollover.ts` reconciliation module wired into the three lifecycle tools, a shared `closeDay`/`carryToDay` helper extracted to keep DRY, two small new tools (`cadence_set_reflection`, `cadence_set_nudge_level`), and a `preferences` echo. Agent-layer work (Tasks 8–10) is instruction text: the installed `CLAUDE.md` snippet, a new linked `PROACTIVITY.md`, and the two slash commands. No schema migration.

**Tech Stack:** TypeScript (ESM, `.js` import specifiers), Drizzle ORM over better-sqlite3, Zod for tool input schemas, Luxon for tz/date math, Vitest for tests, pnpm workspace.

## Global Constraints

- All source imports use `.js` specifiers even for `.ts` files (ESM/NodeNext). Copy verbatim from neighboring files.
- Every MCP tool handler is exported as `handleX(ctx, input)` and registered via `toolRegistrars.push(register)` at module load; results pass through `wrap(...)`.
- No new SQLite tables or columns. Rollover reuses `endedAt`/`reflectionNotes`/`carryCount`/`carryReasons`; preferences live in `~/.cadence/config.json`, not the DB.
- Config keys are optional with safe defaults: `jira.active_sprint_only` defaults to `true`; `nudges.level` defaults to `"medium"`.
- Tests run from `packages/server`: `pnpm test` (vitest). Test env via `makeTestEnv(tz)` from `test/helpers.ts`, which uses an in-memory DB and neutralizes external sources.
- Code whitespace: group declarations together, blank line before control flow / returns / new logical phases. Prefer array methods (map/filter/forEach/reduce) over `for...of`.
- Version bumps land in the final task only (root `package.json` + `packages/server/package.json`), matching the existing dual-version pattern.
- Token/secret values are never echoed back from any tool.

---

### Task 1: Jira `active_sprint_only` config plumbing

**Files:**
- Modify: `packages/server/src/user_config.ts`
- Test: `packages/server/test/config.test.ts`

**Interfaces:**
- Consumes: existing `getJiraConfig()`, `readUserConfig()`, `JiraConfigFile`.
- Produces: `getJiraActiveSprintOnly(): boolean` — effective value, env overrides file, defaults `true`. `JiraConfigFile` gains optional `active_sprint_only?: boolean`.

- [ ] **Step 1: Write the failing test**

Add to `packages/server/test/config.test.ts` (import `getJiraActiveSprintOnly` alongside the existing config imports at the top of the file):

```ts
describe('getJiraActiveSprintOnly', () => {
  const KEY = 'CADENCE_JIRA_ACTIVE_SPRINT_ONLY';

  beforeEach(() => {
    delete process.env[KEY];
  });

  it('defaults to true when nothing is set', () => {
    process.env.CADENCE_CONFIG_PATH = '/nonexistent/cadence-test-config.json';
    expect(getJiraActiveSprintOnly()).toBe(true);
  });

  it('reads false from the config file', () => {
    const dir = mkdtempSync(join(tmpdir(), 'cadence-cfg-'));
    const path = join(dir, 'config.json');
    writeFileSync(path, JSON.stringify({ jira: { active_sprint_only: false } }));
    process.env.CADENCE_CONFIG_PATH = path;
    expect(getJiraActiveSprintOnly()).toBe(false);
  });

  it('env var overrides the file', () => {
    const dir = mkdtempSync(join(tmpdir(), 'cadence-cfg-'));
    const path = join(dir, 'config.json');
    writeFileSync(path, JSON.stringify({ jira: { active_sprint_only: false } }));
    process.env.CADENCE_CONFIG_PATH = path;
    process.env[KEY] = '1';
    expect(getJiraActiveSprintOnly()).toBe(true);
  });
});
```

If `mkdtempSync`/`tmpdir`/`writeFileSync`/`join` are not already imported at the top of the test file, add:

```ts
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm test -- config.test.ts`
Expected: FAIL — `getJiraActiveSprintOnly is not a function` (or import error).

- [ ] **Step 3: Implement**

In `packages/server/src/user_config.ts`, add `active_sprint_only?: boolean;` to the `JiraConfigFile` type:

```ts
export type JiraConfigFile = {
  base_url?: string;
  email?: string;
  token?: string;
  active_sprint_only?: boolean;
};
```

Then add this function near `getJiraConfig`:

```ts
/**
 * Effective active-sprint-only flag. Env var wins over the file; defaults to
 * true so existing installs (and fresh ones) filter to the active sprint.
 */
export function getJiraActiveSprintOnly(): boolean {
  const env = process.env.CADENCE_JIRA_ACTIVE_SPRINT_ONLY;

  if (env !== undefined) return env === '1' || env.toLowerCase() === 'true';

  const file = readUserConfig().jira ?? {};

  return file.active_sprint_only ?? true;
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm test -- config.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/server/src/user_config.ts packages/server/test/config.test.ts
git commit -m "feat(jira): add active_sprint_only config flag (default on)"
```

---

### Task 2: Apply the sprint clause to the Jira JQL

**Files:**
- Modify: `packages/server/src/tools/get_jira_assigned.ts`
- Test: `packages/server/test/tools.test.ts`

**Interfaces:**
- Consumes: `getJiraActiveSprintOnly()` from Task 1.
- Produces: a pure `buildJiraJql(activeSprintOnly: boolean): string` export so the JQL string is testable without a live HTTP call.

- [ ] **Step 1: Write the failing test**

Add to `packages/server/test/tools.test.ts`. Add the import near the other tool imports:

```ts
import { buildJiraJql } from '../src/tools/get_jira_assigned.js';
```

Then a new describe block:

```ts
describe('buildJiraJql', () => {
  it('omits the sprint clause when active_sprint_only is off', () => {
    expect(buildJiraJql(false)).toBe('assignee = currentUser() AND statusCategory != Done');
  });

  it('appends the openSprints clause when on', () => {
    expect(buildJiraJql(true)).toBe(
      'assignee = currentUser() AND statusCategory != Done AND sprint in openSprints()',
    );
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm test -- tools.test.ts`
Expected: FAIL — `buildJiraJql is not a function`.

- [ ] **Step 3: Implement**

In `packages/server/src/tools/get_jira_assigned.ts`, add the import:

```ts
import { getJiraConfig, getJiraActiveSprintOnly, type ConfigSource } from '../user_config.js';
```

Add the exported builder above `handleGetJiraAssigned`:

```ts
export function buildJiraJql(activeSprintOnly: boolean): string {
  const base = 'assignee = currentUser() AND statusCategory != Done';

  return activeSprintOnly ? `${base} AND sprint in openSprints()` : base;
}
```

Replace the hardcoded `jql` line inside `handleGetJiraAssigned`:

```ts
  const jql = buildJiraJql(getJiraActiveSprintOnly());
```

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm test -- tools.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/server/src/tools/get_jira_assigned.ts packages/server/test/tools.test.ts
git commit -m "feat(jira): filter assigned issues to active sprint when enabled"
```

---

### Task 3: Let `cadence_set_jira_credentials` persist `active_sprint_only`

**Files:**
- Modify: `packages/server/src/tools/cadence_set_jira_credentials.ts`
- Test: `packages/server/test/tools.test.ts`

**Interfaces:**
- Consumes: `setJira`, `getJiraActiveSprintOnly` (Task 1).
- Produces: input schema gains optional `active_sprint_only: z.boolean().optional()`; when present it is written to the config file. `SetJiraResult.masked` gains `active_sprint_only: boolean` (the effective value after the write).

- [ ] **Step 1: Write the failing test**

Add to `packages/server/test/tools.test.ts`. Import the handler:

```ts
import { handleSetJiraCredentials } from '../src/tools/cadence_set_jira_credentials.js';
```

Test (uses a real temp config path because this tool writes the file):

```ts
describe('set_jira_credentials active_sprint_only', () => {
  it('persists active_sprint_only=false and reflects it back', () => {
    const dir = mkdtempSync(join(tmpdir(), 'cadence-jira-'));
    process.env.CADENCE_CONFIG_PATH = join(dir, 'config.json');

    const res = handleSetJiraCredentials(env, {
      base_url: 'https://example.atlassian.net',
      email: 'me@example.com',
      token: 'secret-token',
      active_sprint_only: false,
    });

    expect(res.ok).toBe(true);
    expect(res.masked.active_sprint_only).toBe(false);
    expect(getJiraActiveSprintOnly()).toBe(false);
  });
});
```

Ensure `getJiraActiveSprintOnly` and the `node:fs`/`node:os`/`node:path` helpers are imported in this test file (add if missing, mirroring Task 1 Step 1).

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm test -- tools.test.ts`
Expected: FAIL — `active_sprint_only` not on the result / not persisted.

- [ ] **Step 3: Implement**

In `packages/server/src/tools/cadence_set_jira_credentials.ts`:

Update the import:

```ts
import { configPath, getJiraActiveSprintOnly, jiraEnvOverridesActive, setJira } from '../user_config.js';
```

Add to the input schema:

```ts
const InputSchema = z.object({
  base_url: z.string().url(),
  email: z.string().email(),
  token: z.string().min(1),
  active_sprint_only: z.boolean().optional(),
});
```

Add `active_sprint_only: boolean;` to `SetJiraResult.masked`:

```ts
  masked: { base_url: string; email: string; token_length: number; active_sprint_only: boolean };
```

In `handleSetJiraCredentials`, pass the flag through to `setJira` (only when provided) and report the effective value:

```ts
  setJira({
    base_url: baseUrl,
    email: input.email,
    token: input.token,
    ...(input.active_sprint_only === undefined ? {} : { active_sprint_only: input.active_sprint_only }),
  });
```

and in the returned `masked` object add:

```ts
      active_sprint_only: getJiraActiveSprintOnly(),
```

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm test -- tools.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/server/src/tools/cadence_set_jira_credentials.ts packages/server/test/tools.test.ts
git commit -m "feat(jira): set_jira_credentials can persist active_sprint_only"
```

---

### Task 4: Extract shared `closeDay` and `carryToDay` helpers

**Files:**
- Modify: `packages/server/src/domain/tasks.ts` (add `carryToDay`)
- Modify: `packages/server/src/tools/carry_over.ts` (delegate `applyCarry` to `carryToDay`)
- Modify: `packages/server/src/tools/end_day.ts` (extract `closeDay`)
- Test: `packages/server/test/tools.test.ts`

**Interfaces:**
- Produces:
  - `carryToDay(ctx, taskId, destDayId, reasonDate, reason, signalExtra?)` in `domain/tasks.ts` — moves a task to `destDayId`, sets `status='planned'`, increments `carryCount`, appends `{date: reasonDate, reason}` to `carryReasons`, emits the `carry` signal (and `procrastination` when count ≥ 3), returns the updated `Task`.
  - `closeDay(ctx, dayId, notes?: string | null): { completed: Task[]; incomplete: Task[]; new_patterns_recorded: ApiPattern[] }` in `end_day.ts` — sets `endedAt`/`reflectionNotes`, runs pattern extraction, returns the buckets. `handleEndDay` calls it.
- Consumes: existing `recordSignal`, `appendCarryReason`, `extractPatterns`, `recordPatternRow`, `queryActivePatterns`.

This task is refactor-only — behavior must not change. The existing `carry_over` and `end_day` tests are the safety net; we add one direct test for `carryToDay`.

- [ ] **Step 1: Write the failing test**

Add to `packages/server/test/tools.test.ts`:

```ts
import { carryToDay } from '../src/domain/tasks.js';
import { ensureDay } from '../src/domain/days.js';

describe('carryToDay', () => {
  it('moves a task to an explicit destination day and increments carry_count', () => {
    const t = handleAddTask(env, { text: 'Move me' });
    const dest = ensureDay(env.userId, '2099-01-01');

    const moved = carryToDay(env, t!.id, dest.id, '2099-01-01', 'auto-carried at day rollover');

    expect(moved?.dayId).toBe(dest.id);
    expect(moved?.carryCount).toBe(1);
    expect(moved?.status).toBe('planned');
    expect(moved?.carryReasons).toContain('auto-carried at day rollover');
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm test -- tools.test.ts`
Expected: FAIL — `carryToDay is not a function`.

- [ ] **Step 3: Implement `carryToDay` in `domain/tasks.ts`**

Add these imports to `packages/server/src/domain/tasks.ts`:

```ts
import { recordSignal } from './signals.js';
import type { ToolContext } from '../tools/registry.js';
```

Add the function:

```ts
/**
 * Moves a task to an explicit destination day, incrementing carry_count and
 * appending a carry reason dated `reasonDate`. Shared by manual carry_over
 * (dest = tomorrow) and lazy rollover (dest = today). `signalExtra` is folded
 * into the emitted 'carry' signal.
 */
export function carryToDay(
  ctx: ToolContext,
  taskId: string,
  destDayId: string,
  reasonDate: string,
  reason: string,
  signalExtra: Record<string, unknown> = {},
): Task | undefined {
  const existing = getTaskById(taskId);

  if (!existing) throw new Error(`task not found: ${taskId}`);

  const nextCarryCount = existing.carryCount + 1;
  const nextCarryReasons = appendCarryReason(existing.carryReasons, { date: reasonDate, reason });

  getDb()
    .update(tasks)
    .set({
      dayId: destDayId,
      status: 'planned',
      carryCount: nextCarryCount,
      carryReasons: nextCarryReasons,
    })
    .where(eq(tasks.id, taskId))
    .run();

  recordSignal(taskId, 'carry', { reason, ...signalExtra });

  if (nextCarryCount >= 3) {
    recordSignal(taskId, 'procrastination', {
      carry_count: nextCarryCount,
      observation: `carried ${nextCarryCount} times`,
    });
  }

  return getTaskById(taskId);
}
```

Note: `ctx` is currently unused inside `carryToDay` (kept in the signature for symmetry and future use). If the linter rejects an unused parameter, prefix it `_ctx`. Verify with `pnpm lint` in Step 4b.

- [ ] **Step 3b: Make `applyCarry` delegate to `carryToDay`**

In `packages/server/src/tools/carry_over.ts`, replace the body of `applyCarry` (keep the signature) so it computes tomorrow and delegates — removing the duplicated update/signal logic:

```ts
export function applyCarry(
  ctx: ToolContext,
  taskId: string,
  reason: string,
  signalExtra: Record<string, unknown> = {},
) {
  const today = todayInTz(ctx.tz);
  const tomorrow = daysAgo(today, -1);
  const tomorrowDay = ensureDay(ctx.userId, tomorrow);

  return carryToDay(ctx, taskId, tomorrowDay.id, today, reason, signalExtra);
}
```

Update the imports in `carry_over.ts` — it no longer needs `getDb`, `tasks`, `recordSignal`, `appendCarryReason`, or `getTaskById` directly; it needs `carryToDay`:

```ts
import { ensureDay } from '../domain/days.js';
import { carryToDay } from '../domain/tasks.js';
import { daysAgo, todayInTz } from '../domain/time.js';
```

(Remove the now-unused `eq`, `getDb`, `tasks`, `recordSignal`, `appendCarryReason`, `getTaskById` imports.)

- [ ] **Step 3c: Extract `closeDay` in `end_day.ts`**

In `packages/server/src/tools/end_day.ts`, add the exported helper and have `handleEndDay` call it:

```ts
export function closeDay(
  ctx: ToolContext,
  dayId: string,
  notes: string | null = null,
): { completed: Task[]; incomplete: Task[]; new_patterns_recorded: ApiPattern[] } {
  const db = getDb();

  db.update(days)
    .set({ endedAt: nowIso(), reflectionNotes: notes })
    .where(eq(days.id, dayId))
    .run();

  const todays = tasksForDay(dayId);
  const completed = todays.filter((t) => t.status === 'done');
  const incomplete = todays.filter((t) => t.status === 'planned' || t.status === 'in_progress');

  const existingPatterns = queryActivePatterns(ctx, {});
  const newPatterns = extractPatterns({ userId: ctx.userId, dayId, existingPatterns });
  const recorded = newPatterns.map((p) => recordPatternRow(ctx, p));

  return { completed, incomplete, new_patterns_recorded: recorded };
}

export function handleEndDay(ctx: ToolContext, input: Input): EndDayResult {
  const today = todayInTz(ctx.tz);
  const day = ensureDay(ctx.userId, today);

  const { completed, incomplete, new_patterns_recorded } = closeDay(ctx, day.id, input.notes ?? null);

  return { date: today, completed, incomplete, new_patterns_recorded };
}
```

- [ ] **Step 4: Run tests to verify they pass (refactor preserved behavior)**

Run: `pnpm test`
Expected: PASS — the new `carryToDay` test plus all existing `carry_over` / `end_day` tests still green.

- [ ] **Step 4b: Lint**

Run: `pnpm lint`
Expected: no new errors. Fix unused-parameter complaints by prefixing with `_`.

- [ ] **Step 5: Commit**

```bash
git add packages/server/src/domain/tasks.ts packages/server/src/tools/carry_over.ts packages/server/src/tools/end_day.ts packages/server/test/tools.test.ts
git commit -m "refactor: extract carryToDay + closeDay shared helpers"
```

---

### Task 5: Lazy rollover module + wiring

**Files:**
- Create: `packages/server/src/domain/rollover.ts`
- Modify: `packages/server/src/tools/get_today.ts`, `packages/server/src/tools/start_day.ts`, `packages/server/src/tools/get_progress.ts`
- Test: `packages/server/test/rollover.test.ts` (create)

**Interfaces:**
- Produces: `reconcileRollover(ctx): { rolled: boolean; closedDays: string[]; autoCarried: Task[] }` in `domain/rollover.ts`. No-op (returns `{rolled:false, closedDays:[], autoCarried:[]}`) when no stale open day exists. Called at the top of `handleGetToday`, `handleStartDay`, `handleGetProgress`.
- Consumes: `closeDay` (Task 4), `carryToDay` (Task 4), `ensureDay`, `getDb`, `todayInTz`, `nowIso`, schema `days`/`tasks`.

- [ ] **Step 1: Write the failing tests**

Create `packages/server/test/rollover.test.ts`:

```ts
import { describe, expect, it, beforeEach } from 'vitest';
import { eq } from 'drizzle-orm';

import { makeTestEnv, type TestEnv } from './helpers.js';
import { reconcileRollover } from '../src/domain/rollover.js';
import { ensureDay } from '../src/domain/days.js';
import { tasksForDay } from '../src/domain/tasks.js';
import { days, tasks } from '../src/db/schema.js';
import { newId } from '../src/domain/ids.js';

let env: TestEnv;

beforeEach(() => {
  env = makeTestEnv('UTC');
});

// Helper: make a started-but-not-ended day on an explicit past date with one planned task.
function seedOpenDay(date: string, taskText: string) {
  const day = ensureDay(env.userId, date);
  env.db.update(days).set({ startedAt: '2020-01-01T00:00:00.000Z' }).where(eq(days.id, day.id)).run();

  const taskId = newId();
  env.db.insert(tasks).values({
    id: taskId,
    userId: env.userId,
    dayId: day.id,
    originDayId: day.id,
    source: 'user',
    text: taskText,
    status: 'planned',
  }).run();

  return { dayId: day.id, taskId };
}

describe('reconcileRollover', () => {
  it('is a no-op when the only open day is today', () => {
    const today = '2026-06-24';
    const day = ensureDay(env.userId, today);
    env.db.update(days).set({ startedAt: '2026-06-24T08:00:00.000Z' }).where(eq(days.id, day.id)).run();

    const res = reconcileRollover(env, today);

    expect(res.rolled).toBe(false);
    expect(res.closedDays).toEqual([]);
    expect(res.autoCarried).toEqual([]);
  });

  it('closes a stale open day and carries its planned tasks to today', () => {
    const { dayId: staleId, taskId } = seedOpenDay('2026-06-23', 'Carry me');

    const res = reconcileRollover(env, '2026-06-24');

    expect(res.rolled).toBe(true);
    expect(res.closedDays).toEqual(['2026-06-23']);

    const staleDay = env.db.select().from(days).where(eq(days.id, staleId)).get();
    expect(staleDay!.endedAt).toBeTruthy();

    const todayDay = ensureDay(env.userId, '2026-06-24');
    const carried = tasksForDay(todayDay.id);
    expect(carried).toHaveLength(1);
    expect(carried[0]!.id).toBe(taskId);
    expect(carried[0]!.carryCount).toBe(1);
    expect(carried[0]!.carryReasons).toContain('auto-carried at day rollover');
  });

  it('closes multiple stale days in chronological order', () => {
    seedOpenDay('2026-06-22', 'Old');
    seedOpenDay('2026-06-23', 'Newer');

    const res = reconcileRollover(env, '2026-06-24');

    expect(res.closedDays).toEqual(['2026-06-22', '2026-06-23']);

    const todayDay = ensureDay(env.userId, '2026-06-24');
    expect(tasksForDay(todayDay.id)).toHaveLength(2);
  });

  it('ignores prior days that were never started (forgotten-check-off path)', () => {
    const day = ensureDay(env.userId, '2026-06-23'); // startedAt stays null
    const taskId = newId();
    env.db.insert(tasks).values({
      id: taskId, userId: env.userId, dayId: day.id, originDayId: day.id,
      source: 'user', text: 'Never opened', status: 'planned',
    }).run();

    const res = reconcileRollover(env, '2026-06-24');

    expect(res.rolled).toBe(false);
    const stillThere = tasksForDay(day.id);
    expect(stillThere).toHaveLength(1);
    expect(stillThere[0]!.carryCount).toBe(0);
  });

  it('is idempotent when called twice for the same today', () => {
    seedOpenDay('2026-06-23', 'Carry me');

    reconcileRollover(env, '2026-06-24');
    const second = reconcileRollover(env, '2026-06-24');

    expect(second.rolled).toBe(false);
    const todayDay = ensureDay(env.userId, '2026-06-24');
    expect(tasksForDay(todayDay.id)).toHaveLength(1); // not duplicated
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `pnpm test -- rollover.test.ts`
Expected: FAIL — cannot import `reconcileRollover`.

- [ ] **Step 3: Implement `domain/rollover.ts`**

Create `packages/server/src/domain/rollover.ts`:

```ts
import { and, asc, eq, isNotNull, isNull, lt } from 'drizzle-orm';
import { getDb } from '../db/client.js';
import { days, tasks } from '../db/schema.js';
import type { ToolContext } from '../tools/registry.js';
import { ensureDay } from './days.js';
import { carryToDay, tasksForDay, type Task } from './tasks.js';
import { closeDay } from '../tools/end_day.js';
import { nowIso, todayInTz } from './time.js';

const AUTO_CARRY_REASON = 'auto-carried at day rollover';

export type RolloverResult = {
  rolled: boolean;
  closedDays: string[];
  autoCarried: Task[];
};

/**
 * Lazy day rollover. Closes any started-but-not-ended day whose date is before
 * `today`, carries its still-open tasks forward to today, and opens today.
 * A no-op when the only open day is today, so it is cheap to call on every
 * lifecycle tool. `today` defaults to the user's tz "today" but is injectable
 * for testing.
 */
export function reconcileRollover(ctx: ToolContext, today = todayInTz(ctx.tz)): RolloverResult {
  const db = getDb();

  const staleDays = db
    .select()
    .from(days)
    .where(and(eq(days.userId, ctx.userId), isNotNull(days.startedAt), isNull(days.endedAt), lt(days.date, today)))
    .orderBy(asc(days.date))
    .all();

  if (staleDays.length === 0) {
    // Still ensure today exists + is open, but report no rollover.
    const todayDay = ensureDay(ctx.userId, today);

    if (todayDay.startedAt === null) {
      db.update(days).set({ startedAt: nowIso() }).where(eq(days.id, todayDay.id)).run();
    }

    return { rolled: false, closedDays: [], autoCarried: [] };
  }

  const todayDay = ensureDay(ctx.userId, today);
  const closedDays: string[] = [];
  const autoCarriedIds: string[] = [];

  staleDays.forEach((stale) => {
    const open = tasksForDay(stale.id).filter(
      (t) => t.status === 'planned' || t.status === 'in_progress',
    );

    open.forEach((t) => {
      carryToDay(ctx, t.id, todayDay.id, today, AUTO_CARRY_REASON, { auto: true });
      autoCarriedIds.push(t.id);
    });

    closeDay(ctx, stale.id, null);
    closedDays.push(stale.date);
  });

  if (todayDay.startedAt === null) {
    db.update(days).set({ startedAt: nowIso() }).where(eq(days.id, todayDay.id)).run();
  }

  const autoCarried = tasksForDay(todayDay.id).filter((t) => autoCarriedIds.includes(t.id));

  return { rolled: true, closedDays, autoCarried };
}
```

Note the ordering: tasks are carried **before** `closeDay` runs on the stale day, so `closeDay`'s `incomplete` bucket reflects the post-carry (empty) state and pattern extraction sees the real outcome. Carrying reassigns `dayId` to today, so the stale day's `tasksForDay` no longer includes them.

- [ ] **Step 4: Run tests to verify they pass**

Run: `pnpm test -- rollover.test.ts`
Expected: PASS (all 5).

- [ ] **Step 4b: Wire into the three lifecycle tools**

In `packages/server/src/tools/get_today.ts`, import and call at the top of `handleGetToday`:

```ts
import { reconcileRollover } from '../domain/rollover.js';
```

```ts
export function handleGetToday(ctx: ToolContext, _input: Input) {
  reconcileRollover(ctx);

  const date = todayInTz(ctx.tz);
  const day = ensureDay(ctx.userId, date);
  const tasks = tasksForDay(day.id);

  return { day, tasks };
}
```

In `packages/server/src/tools/get_progress.ts`, add the import and call `reconcileRollover(ctx);` as the first line of `handleGetProgress` (before `const date = ...`).

In `packages/server/src/tools/start_day.ts`, add the import and call `reconcileRollover(ctx);` as the first line of `handleStartDay` (before `const today = ...`). The existing `startedAt` set in `handleStartDay` becomes redundant but harmless; leave it.

- [ ] **Step 4c: Run the full suite**

Run: `pnpm test`
Expected: PASS — existing lifecycle tests still green with rollover wired in.

- [ ] **Step 5: Commit**

```bash
git add packages/server/src/domain/rollover.ts packages/server/src/tools/get_today.ts packages/server/src/tools/get_progress.ts packages/server/src/tools/start_day.ts packages/server/test/rollover.test.ts
git commit -m "feat: lazy automatic day rollover wired into lifecycle tools"
```

---

### Task 6: `cadence_set_reflection` tool

**Files:**
- Create: `packages/server/src/tools/cadence_set_reflection.ts`
- Modify: `packages/server/src/tools/index.ts` (register import)
- Test: `packages/server/test/tools.test.ts`

**Interfaces:**
- Produces: `handleSetReflection(ctx, { date, notes }): { ok: boolean; date: string }`. Writes `reflectionNotes` to the day row for `date`. Throws if no day row exists for that date.
- Consumes: `getDayByDate`, `getDb`, schema `days`, `parseISODate`.

- [ ] **Step 1: Write the failing test**

Add to `packages/server/test/tools.test.ts`:

```ts
import { handleSetReflection } from '../src/tools/cadence_set_reflection.js';

describe('set_reflection', () => {
  it('writes reflection notes to an existing day', () => {
    const day = ensureDay(env.userId, '2026-06-23');

    const res = handleSetReflection(env, { date: '2026-06-23', notes: 'closed automatically; good day' });

    expect(res.ok).toBe(true);
    const reloaded = env.db.select().from(days).where(eq(days.id, day.id)).get();
    expect(reloaded!.reflectionNotes).toBe('closed automatically; good day');
  });

  it('throws when the day does not exist', () => {
    expect(() => handleSetReflection(env, { date: '2099-12-31', notes: 'x' })).toThrow();
  });
});
```

Ensure `ensureDay`, `days`, and `eq` are imported in the test file (added in earlier tasks).

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm test -- tools.test.ts`
Expected: FAIL — cannot import `handleSetReflection`.

- [ ] **Step 3: Implement**

Create `packages/server/src/tools/cadence_set_reflection.ts`:

```ts
import { z } from 'zod';
import { eq } from 'drizzle-orm';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { wrap, toolRegistrars, type ToolContext } from './registry.js';
import { getDb } from '../db/client.js';
import { days } from '../db/schema.js';
import { getDayByDate } from '../domain/days.js';
import { parseISODate } from '../domain/time.js';

const InputSchema = z.object({
  date: z.string(),
  notes: z.string(),
});

type Input = z.infer<typeof InputSchema>;

export type SetReflectionResult = { ok: boolean; date: string };

export function handleSetReflection(ctx: ToolContext, input: Input): SetReflectionResult {
  const date = parseISODate(input.date);
  const day = getDayByDate(ctx.userId, date);

  if (!day) throw new Error(`no day record for ${date}`);

  getDb().update(days).set({ reflectionNotes: input.notes }).where(eq(days.id, day.id)).run();

  return { ok: true, date };
}

export const register = (server: McpServer, ctx: ToolContext): void => {
  server.registerTool(
    'cadence_set_reflection',
    {
      description:
        'Sets the free-text reflection notes for a day by date (YYYY-MM-DD). Used after lazy rollover auto-closes a day overnight, so the user can still add a reflection on the next session. Throws if no day record exists for that date.',
      inputSchema: InputSchema,
    },
    async (input) => wrap(handleSetReflection(ctx, input)),
  );
};

toolRegistrars.push(register);
```

Add the import to `packages/server/src/tools/index.ts`. The import block is alphabetical and uses side-effect imports — insert this line in alphabetical position, immediately after `import './cadence_set_nudge_level.js';` (added in Task 7) or, if Task 7 isn't done yet, after `import './cadence_set_jira_credentials.js';`:

```ts
import './cadence_set_reflection.js';
```

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm test -- tools.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/server/src/tools/cadence_set_reflection.ts packages/server/src/tools/index.ts packages/server/test/tools.test.ts
git commit -m "feat: add cadence_set_reflection for post-rollover reflection"
```

---

### Task 7: Nudge level — config, `cadence_set_nudge_level` tool, and `preferences` echo

**Files:**
- Modify: `packages/server/src/user_config.ts` (nudge level read/write + `UserConfigFile`)
- Create: `packages/server/src/tools/cadence_set_nudge_level.ts`
- Modify: `packages/server/src/tools/index.ts` (register import)
- Modify: `packages/server/src/tools/start_day.ts` and `packages/server/src/tools/get_today.ts` (add `preferences` to results)
- Test: `packages/server/test/config.test.ts`, `packages/server/test/tools.test.ts`

**Interfaces:**
- Produces:
  - `NudgeLevel = 'off' | 'low' | 'medium' | 'high'`, `getNudgeLevel(): NudgeLevel` (defaults `'medium'`), `setNudgeLevel(level: NudgeLevel): void` in `user_config.ts`. `UserConfigFile` gains `nudges?: { level?: NudgeLevel }`.
  - `handleSetNudgeLevel(ctx, { level }): { ok: boolean; level: NudgeLevel }`.
  - `preferences: { nudge_level: NudgeLevel }` added to `StartDayResult` and to the `get_today` result object.
- Consumes: existing `readUserConfig`, `writeUserConfig`.

- [ ] **Step 1: Write the failing config test**

Add to `packages/server/test/config.test.ts`:

```ts
import { getNudgeLevel, setNudgeLevel } from '../src/user_config.js';

describe('nudge level', () => {
  it('defaults to medium', () => {
    process.env.CADENCE_CONFIG_PATH = '/nonexistent/cadence-test-config.json';
    expect(getNudgeLevel()).toBe('medium');
  });

  it('round-trips through setNudgeLevel', () => {
    const dir = mkdtempSync(join(tmpdir(), 'cadence-nudge-'));
    process.env.CADENCE_CONFIG_PATH = join(dir, 'config.json');
    setNudgeLevel('high');
    expect(getNudgeLevel()).toBe('high');
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm test -- config.test.ts`
Expected: FAIL — cannot import `getNudgeLevel`.

- [ ] **Step 3: Implement config functions**

In `packages/server/src/user_config.ts`:

```ts
export type NudgeLevel = 'off' | 'low' | 'medium' | 'high';

export type UserConfigFile = {
  jira?: JiraConfigFile;
  nudges?: { level?: NudgeLevel };
};

const NUDGE_LEVELS: NudgeLevel[] = ['off', 'low', 'medium', 'high'];

export function getNudgeLevel(): NudgeLevel {
  const level = readUserConfig().nudges?.level;

  return level && NUDGE_LEVELS.includes(level) ? level : 'medium';
}

export function setNudgeLevel(level: NudgeLevel): void {
  writeUserConfig({ nudges: { level } });
}
```

(The existing `UserConfigFile` type currently declares only `jira?`. Replace it with the version above so `nudges` is recognized.)

- [ ] **Step 4: Run config test to verify it passes**

Run: `pnpm test -- config.test.ts`
Expected: PASS.

- [ ] **Step 5: Write the failing tool + preferences tests**

Add to `packages/server/test/tools.test.ts`:

```ts
import { handleSetNudgeLevel } from '../src/tools/cadence_set_nudge_level.js';
import { handleStartDay } from '../src/tools/start_day.js';

describe('set_nudge_level', () => {
  it('persists a valid level and echoes it in get_today preferences', () => {
    const dir = mkdtempSync(join(tmpdir(), 'cadence-nudge-tool-'));
    process.env.CADENCE_CONFIG_PATH = join(dir, 'config.json');

    const res = handleSetNudgeLevel(env, { level: 'high' });
    expect(res.ok).toBe(true);
    expect(res.level).toBe('high');

    const today = handleGetToday(env, {});
    expect(today.preferences.nudge_level).toBe('high');
  });

  it('start_day reports default medium preferences when unset', async () => {
    process.env.CADENCE_CONFIG_PATH = '/nonexistent/cadence-test-config.json';
    const res = await handleStartDay(env, {});
    expect(res.preferences.nudge_level).toBe('medium');
  });
});
```

- [ ] **Step 6: Run to verify it fails**

Run: `pnpm test -- tools.test.ts`
Expected: FAIL — cannot import `handleSetNudgeLevel`; `preferences` missing.

- [ ] **Step 7: Implement the tool**

Create `packages/server/src/tools/cadence_set_nudge_level.ts`:

```ts
import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { wrap, toolRegistrars, type ToolContext } from './registry.js';
import { setNudgeLevel, type NudgeLevel } from '../user_config.js';

const InputSchema = z.object({
  level: z.enum(['off', 'low', 'medium', 'high']),
});

type Input = z.infer<typeof InputSchema>;

export type SetNudgeLevelResult = { ok: boolean; level: NudgeLevel };

export function handleSetNudgeLevel(_ctx: ToolContext, input: Input): SetNudgeLevelResult {
  setNudgeLevel(input.level);

  return { ok: true, level: input.level };
}

export const register = (server: McpServer, ctx: ToolContext): void => {
  server.registerTool(
    'cadence_set_nudge_level',
    {
      description:
        "Sets the proactivity level for mid-session nudges: off | low | medium | high (default medium). Stored in ~/.cadence/config.json and echoed back in start_day/get_today's preferences block. The server never acts on it — the agent reads it to self-govern how aggressively it surfaces Slack/Gmail/Calendar items.",
      inputSchema: InputSchema,
    },
    async (input) => wrap(handleSetNudgeLevel(ctx, input)),
  );
};

toolRegistrars.push(register);
```

Add `import './cadence_set_nudge_level.js';` to `packages/server/src/tools/index.ts` in alphabetical position — immediately after `import './cadence_record_cross_reference.js';` and before `import './cadence_set_jira_credentials.js';`.

- [ ] **Step 8: Add the `preferences` echo**

In `packages/server/src/tools/get_today.ts`:

```ts
import { getNudgeLevel } from '../user_config.js';
```

```ts
  return { day, tasks, preferences: { nudge_level: getNudgeLevel() } };
```

In `packages/server/src/tools/start_day.ts`, add the import, add `preferences: { nudge_level: NudgeLevel }` to the `StartDayResult` type, and include it in the returned object:

```ts
import { getNudgeLevel, type NudgeLevel } from '../user_config.js';
```

Add to `StartDayResult`:

```ts
  preferences: { nudge_level: NudgeLevel };
```

Add to the `return {` object at the end of `handleStartDay`:

```ts
    preferences: { nudge_level: getNudgeLevel() },
```

- [ ] **Step 9: Run the full suite**

Run: `pnpm test`
Expected: PASS.

- [ ] **Step 10: Commit**

```bash
git add packages/server/src/user_config.ts packages/server/src/tools/cadence_set_nudge_level.ts packages/server/src/tools/index.ts packages/server/src/tools/get_today.ts packages/server/src/tools/start_day.ts packages/server/test/config.test.ts packages/server/test/tools.test.ts
git commit -m "feat: nudge level config, set_nudge_level tool, preferences echo"
```

---

### Task 8: Slash commands — select-all-that-apply checkoff & checkin

**Files:**
- Modify: `packages/server/skill/commands/cadence-checkoff.md`
- Modify: `packages/server/skill/commands/cadence-checkin.md`
- Modify: `packages/skill/commands/cadence-checkoff.md`
- Modify: `packages/skill/commands/cadence-checkin.md`

Both package copies must stay in sync (the `packages/skill` copy is the standalone skill package; `packages/server/skill` is bundled by `install-skill`). This task has no unit test — it is instruction text, verified by inspection and the Task 10 smoke pass.

- [ ] **Step 1: Rewrite `cadence-checkoff.md` to drive the multi-select picker**

Replace the body (keep the YAML frontmatter, but update the `description` line) of both `packages/server/skill/commands/cadence-checkoff.md` and `packages/skill/commands/cadence-checkoff.md` with:

```markdown
---
description: Cadence — mark tasks done with a select-all-that-apply picker
argument-hint: (optional) <task text>
allowed-tools: mcp__cadence__*
---

Mark one or more tasks done using a multi-select picker.

1. Call `cadence_get_today`. Collect `tasks` with `status='planned'` or `status='in_progress'`.
2. If `$ARGUMENTS` is non-empty and matches exactly one task, you may check that one off directly.
   Otherwise, present a **multi-select** ("select all that apply") listing each actionable task as a
   toggleable option — label each with its text (truncate long titles) and note in-progress ones.
   Ask: "Which of these are done?"
3. For every task the user selects, call `cadence_check_off` with its `task_id`. These calls are
   independent — issue them together. If the user volunteered effort ("that was quick" → 'xs',
   "took forever" → 'l'), pass `size_actual`; otherwise omit.
4. Confirm tersely with a count: "Marked 3 done." If nothing was selected, say so and stop.
```

- [ ] **Step 2: Update `cadence-checkin.md` to offer the picker**

In both `cadence-checkin.md` copies, after the existing 3-line summary instructions, append a step:

```markdown
5. After the summary, if any tasks are `planned` or `in_progress`, offer to update status with a
   **multi-select** picker: "Update any of these? (select all that are now done or in progress)".
   - For tasks the user marks done → `cadence_check_off`.
   - For tasks the user marks in progress → `cadence_update_task` with `status='in_progress'`.
   Skip the offer silently if there are no actionable tasks. Do not add new tasks here.
```

- [ ] **Step 3: Verify the two copies are byte-identical**

Run:
```bash
diff packages/server/skill/commands/cadence-checkoff.md packages/skill/commands/cadence-checkoff.md && \
diff packages/server/skill/commands/cadence-checkin.md packages/skill/commands/cadence-checkin.md && echo "in sync"
```
Expected: `in sync` (no diff output).

- [ ] **Step 4: Commit**

```bash
git add packages/server/skill/commands/cadence-checkoff.md packages/skill/commands/cadence-checkin.md packages/skill/commands/cadence-checkoff.md packages/skill/commands/cadence-checkin.md
git commit -m "feat(skill): select-all-that-apply checkoff and checkin pickers"
```

---

### Task 9: Snippet rollover/nudge behavior + linked `PROACTIVITY.md` + install wiring

**Files:**
- Modify: `packages/server/skill/CADENCE-CLAUDE.md` and `packages/skill/CADENCE-CLAUDE.md`
- Create: `packages/server/skill/PROACTIVITY.md` and `packages/skill/PROACTIVITY.md`
- Modify: `packages/server/src/cli/install-skill.ts`
- Modify: `packages/server/skill/commands/cadence-setup.md` and `packages/skill/commands/cadence-setup.md`
- Create: `packages/server/test/install_skill.test.ts` (does not exist yet — model its temp-home setup on the existing `packages/server/test/install_desktop.test.ts`)

**Interfaces:**
- Consumes: `installSkill()` existing copy/inject machinery.
- Produces: `install-skill` also copies `PROACTIVITY.md` into `~/.claude/cadence/PROACTIVITY.md`.

- [ ] **Step 1: Create `PROACTIVITY.md` (both copies, identical)**

Create `packages/server/skill/PROACTIVITY.md` and `packages/skill/PROACTIVITY.md`:

```markdown
# Cadence proactivity levels

The Cadence `start_day` / `get_today` result includes `preferences.nudge_level`
(`off` | `low` | `medium` | `high`, default `medium`). Read it at the start of
each session and govern how aggressively you surface actionable items from
Slack / Gmail / Calendar MCPs (only when such an MCP is loaded).

All levels are **turn-gated**: you act only on turns where the user sends a
message. There is no background timer. "High" means "scan on most turns,"
not "scan every N minutes while the user is away."

Guards at every level:
- Only surface **new** actionable items — never re-surface what a prior digest
  or nudge already covered this session.
- If the user declined adding an item this session, do not re-offer it.
- Skip quick lookups and anything inside an existing task's scope.
- Best-effort: if a source MCP is slow or unavailable, skip it; never block the
  user's actual request.
- "Prefer silence over noise" wins ties.

## off
Start-of-day digest only. Never scan mid-session.

## low
Scan only when the conversation already touches related work. No volunteered
scans.

## medium (default)
Start-of-day digest + scan when context suggests it + a catch-up scan when many
turns have passed since the last one. Opportunistic, not every turn.

## high
Lightweight scan on most turns before responding; surface genuinely new
actionable items promptly, subject to the guards above.

## Start-of-day digest (all levels except where noted)
On the first message of a session, after `start_day`, if a Slack/Gmail/Calendar
MCP is loaded, pull a ~24h window from each and bucket every item:
- completion evidence for an auto-carried/open task → feed it into the
  auto-carry "any of these actually done?" multi-select (see rollover below);
- actionable-but-untracked ("owe a reply", "meeting needs prep") → offer to add
  as tasks;
- relates to an existing task → record via `cadence_record_cross_reference`
  (silent, no permission needed).
Surface ONE tight digest, not a recitation.
```

- [ ] **Step 2: Add rollover + nudge clauses to the snippet (both copies)**

In both `CADENCE-CLAUDE.md` files, inside the "On the FIRST user message" section (after the `cadence_start_day` handling), add:

```markdown
  - If `start_day` reports auto-carried tasks (tasks carried with reason
    "auto-carried at day rollover") OR `closedDays` is non-empty, the day rolled
    over automatically overnight. Before treating the carried tasks as still-open,
    scan connected sources (Jira status, GitHub PR state, and — if loaded — Slack,
    Gmail, Calendar) for completion evidence. Present ONE multi-select:
    "These auto-carried from {dates}; any actually done?" Check off the selected
    ones with `cadence_confirm_completed`/`cadence_check_off`; leave the rest.
  - If a day was auto-closed (`closedDays` non-empty), offer once: "Yesterday
    closed automatically overnight — want to add a quick reflection?" If the user
    answers, call `cadence_set_reflection({ date, notes })`. If they decline, move on.
  - Read `preferences.nudge_level` and follow `~/.claude/cadence/PROACTIVITY.md`
    for how proactively to surface Slack/Gmail/Calendar items this session.
```

Also add a one-line pointer near the top of the "When to act proactively" section:

```markdown
Proactivity is tunable: see `~/.claude/cadence/PROACTIVITY.md`, keyed to
`preferences.nudge_level` from the Cadence start-of-day result.
```

- [ ] **Step 3: Add the proactivity question to `cadence-setup.md` (both copies)**

In both `cadence-setup.md` files, add a setup step:

```markdown
- **Proactivity level.** Ask: "How proactive should Cadence be about surfacing
  Slack/Gmail/Calendar items? off / low / medium / high (default medium)."
  Write the answer with `cadence_set_nudge_level({ level })`.
- **Jira sprint filter.** Mention current state and offer to toggle: Cadence
  filters Jira to the active sprint by default. To change it, call
  `cadence_set_jira_credentials` with `active_sprint_only` set accordingly.
```

- [ ] **Step 4: Wire `install-skill` to copy `PROACTIVITY.md`**

In `packages/server/src/cli/install-skill.ts`, inside `installSkill()`, after the `injectSnippet(...)` call and before/after the command copy, add a copy of `PROACTIVITY.md` to `~/.claude/cadence/`:

```ts
  const cadenceDir = join(claudeHome, 'cadence');
  mkdirSync(cadenceDir, { recursive: true });
  copyFileSync(join(root, 'PROACTIVITY.md'), join(cadenceDir, 'PROACTIVITY.md'));
  console.log(`Cadence: installed PROACTIVITY.md to ${cadenceDir}`);
```

(`mkdirSync`, `copyFileSync`, `join` are already imported at the top of the file.)

- [ ] **Step 5: Test the install copies PROACTIVITY.md**

`installSkill()` resolves its target from `homedir()` with no override env var (unlike `install-desktop`, which honors `CADENCE_DESKTOP_CONFIG_PATH`). So the test overrides `HOME`/`USERPROFILE` to redirect `homedir()` into a temp dir. Create `packages/server/test/install_skill.test.ts`:

```ts
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

import { installSkill } from '../src/cli/install-skill.js';

let scratch: string;
let prevHome: string | undefined;
let prevUserProfile: string | undefined;

beforeEach(() => {
  scratch = mkdtempSync(join(tmpdir(), 'cadence-skill-'));
  prevHome = process.env.HOME;
  prevUserProfile = process.env.USERPROFILE;
  process.env.HOME = scratch;
  process.env.USERPROFILE = scratch;
});

afterEach(() => {
  if (prevHome === undefined) delete process.env.HOME; else process.env.HOME = prevHome;
  if (prevUserProfile === undefined) delete process.env.USERPROFILE; else process.env.USERPROFILE = prevUserProfile;
  rmSync(scratch, { recursive: true, force: true });
});

describe('installSkill', () => {
  it('installs PROACTIVITY.md into ~/.claude/cadence', () => {
    installSkill();

    const p = join(scratch, '.claude', 'cadence', 'PROACTIVITY.md');
    expect(existsSync(p)).toBe(true);
    expect(readFileSync(p, 'utf8')).toContain('Cadence proactivity levels');
  });
});
```

Note: `homedir()` reads `HOME`/`USERPROFILE` at call time on the supported platforms, so this override works without module mocking. If a `homedir()` cache surprises this on the CI platform, fall back to verifying the copy logic by asserting the bundled `packages/server/skill/PROACTIVITY.md` exists and `installSkill` runs without throwing.

- [ ] **Step 6: Run tests + verify copies in sync**

Run:
```bash
pnpm test -- install_skill.test.ts
diff packages/server/skill/CADENCE-CLAUDE.md packages/skill/CADENCE-CLAUDE.md && \
diff packages/server/skill/PROACTIVITY.md packages/skill/PROACTIVITY.md && \
diff packages/server/skill/commands/cadence-setup.md packages/skill/commands/cadence-setup.md && echo "in sync"
```
Expected: test PASS; `in sync`.

- [ ] **Step 7: Commit**

```bash
git add packages/server/skill packages/skill packages/server/src/cli/install-skill.ts packages/server/test/install_skill.test.ts
git commit -m "feat(skill): rollover/reflection/nudge snippet behavior + PROACTIVITY.md"
```

---

### Task 10: Release — version bumps, CHANGELOG, full verification

**Files:**
- Modify: `package.json` (root), `packages/server/package.json`
- Modify: `CHANGELOG.md`, `packages/server/CHANGELOG.md`

**Interfaces:** none (release task).

- [ ] **Step 1: Bump versions**

Current values (confirmed): root `package.json` is `0.1.3`; `packages/server/package.json` is `0.5.0`. The two version lines are tracked independently (root is the repo meta-package; the server is the published `@ofrusch/cadence`).

- Set `packages/server/package.json` → `0.6.0` (this is the user-facing release version).
- Bump root `package.json` → `0.1.4` (patch bump, matching the prior lockstep-but-independent convention).

- [ ] **Step 2: Add CHANGELOG entries**

Add a `## 0.6.0` section to both `CHANGELOG.md` (root) and `packages/server/CHANGELOG.md`, matching the existing entry format:

```markdown
## 0.6.0

### Added
- Jira pulls can filter to the active sprint (`jira.active_sprint_only`, default on; toggle via `/cadence-setup` or `cadence_set_jira_credentials`).
- Lazy automatic day rollover: opening or touching Cadence on a new day auto-closes the prior open day (running pattern extraction), carries its open tasks forward, and opens today — no manual end/start step.
- `cadence_set_reflection` tool to add reflection notes to a day auto-closed overnight.
- Tunable proactivity (`nudges.level`: off/low/medium/high, default medium) via `cadence_set_nudge_level`, surfaced in `start_day`/`get_today` as a `preferences` block and documented in `PROACTIVITY.md`.
- Select-all-that-apply pickers for `/cadence-checkoff` and `/cadence-checkin`.

### Changed
- Untouched prior-day tasks now auto-carry forward (surfacing as carryovers) instead of nagging as forgotten check-offs, except for days that were never started.

No database migration required.
```

- [ ] **Step 3: Full verification — the evidence gate**

Run all three and confirm output before claiming done:

```bash
cd packages/server && pnpm test 2>&1 | tail -20
pnpm -C packages/server lint
pnpm -C packages/server build
```

Expected: all tests pass (count should exceed the pre-change 66), lint clean, build succeeds.

- [ ] **Step 4: Commit**

```bash
git add package.json packages/server/package.json CHANGELOG.md packages/server/CHANGELOG.md
git commit -m "chore: bump to 0.6.0 with CHANGELOG entry"
```

---

## Self-Review

**Spec coverage check (§ → task):**
- §3 Jira active-sprint filter → Tasks 1, 2, 3 (config, JQL, write path); setup wording in Task 9. ✅
- §4 Lazy rollover → Tasks 4 (shared helpers), 5 (module + wiring); agent completion-check + reflection offer in Task 9; `cadence_set_reflection` in Task 6. ✅
- §5 Select-all-that-apply → Task 8. ✅
- §6 Proactive pulls → Task 7 (config/tool/echo) + Task 9 (PROACTIVITY.md, snippet, setup). ✅
- §7 Consolidated config → Tasks 1, 7. ✅
- §8 Testing → tests folded into each task; rollover heaviest (Task 5). ✅
- §9 Rollout (0.6.0, no migration) → Task 10; no-migration verified by reusing existing columns/config. ✅

**Placeholder scan:** No TBD/TODO; every code step shows real code; every test step shows real assertions. The only deliberate "match the existing file" instructions are in Task 9 Step 5 (install test setup) and Task 10 Step 1 (version convention) — both point at concrete files/commands to read, not vague hand-waving.

**Type consistency:** `carryToDay` signature is identical in its definition (Task 4) and call sites (Tasks 4, 5). `closeDay(ctx, dayId, notes)` defined and called consistently (Tasks 4, 5). `NudgeLevel` defined once in `user_config.ts` (Task 7), imported by the tool and `start_day`. `reconcileRollover(ctx, today?)` definition (Task 5) matches its test calls and the wired no-arg calls. `preferences.nudge_level` shape identical in `get_today`, `start_day`, and tests.
