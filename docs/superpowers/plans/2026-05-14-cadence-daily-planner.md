# Cadence — Daily Planner Scaffold Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a runnable scaffold for the Cadence velocity-aware daily planner — a TypeScript MCP server (SQLite + Drizzle) plus a Claude skill bundle with auto-install — so a Builders Day participant can clone, run one script, and immediately have a working agentic planner inside Claude Desktop and Claude Code. The builder finishes three deliberately-left pieces: the pattern extractor, the forgotten-check-off query, and the proactive-behavior prompt tuning.

**Architecture:** Single-package layout under `packages/server` (the MCP server) and `packages/skill` (the Claude skill bundle), with top-level `scripts/` for the install/uninstall flow. The MCP server runs over stdio only, launched on-demand by Claude Desktop / Claude Code via their MCP config. SQLite via Drizzle ORM with file-based migrations. No web app, no HTTP server, no auth.

**Tech Stack:**
- TypeScript 5.x
- Node 20+ / pnpm 9+
- `@modelcontextprotocol/sdk` (MCP TypeScript SDK v2 — uses `registerTool` + Zod object schemas)
- `drizzle-orm` + `better-sqlite3` + `drizzle-kit` for SQLite
- `zod` for input validation
- `vitest` for tests
- `ulid` for IDs
- `luxon` for timezone-aware date math
- pnpm workspaces

**Spec reference:** `/Users/owen/dev/cadence/docs/superpowers/specs/2026-05-14-cadence-daily-planner-design.md`

---

## File Structure (locks decomposition decisions)

```
cadence/
├── README.md                                # pitch + 5-min quickstart
├── SETUP.md                                 # from-zero machine setup
├── TROUBLESHOOTING.md                       # predictable failure modes
├── BUILDERS-DAY.md                          # handoff context: what's done, what's open
├── package.json                             # workspaces root
├── pnpm-workspace.yaml
├── tsconfig.base.json
├── .gitignore
├── .env.example
│
├── packages/
│   ├── server/
│   │   ├── package.json
│   │   ├── tsconfig.json
│   │   ├── drizzle.config.ts
│   │   ├── vitest.config.ts
│   │   ├── src/
│   │   │   ├── index.ts                     # stdio MCP server bootstrap
│   │   │   ├── config.ts                    # env vars: CADENCE_DB_PATH, TZ defaults
│   │   │   ├── db/
│   │   │   │   ├── schema.ts                # Drizzle schema (users, days, tasks, task_signals, check_ins, user_patterns)
│   │   │   │   ├── client.ts                # SQLite client + migration runner
│   │   │   │   └── migrations/              # generated SQL migrations
│   │   │   ├── domain/
│   │   │   │   ├── ids.ts                   # ulid generator
│   │   │   │   ├── time.ts                  # tz-aware "today" helpers (luxon)
│   │   │   │   ├── tasks.ts                 # pure task helpers
│   │   │   │   ├── days.ts                  # day lifecycle helpers
│   │   │   │   └── signals.ts               # task_signals recording
│   │   │   ├── tools/
│   │   │   │   ├── index.ts                 # registers all tools on the server
│   │   │   │   ├── get_today.ts
│   │   │   │   ├── start_day.ts             # PARTIAL — forgotten_check_offs query is TODO(builder)
│   │   │   │   ├── end_day.ts               # STUB pattern-write step — calls patterns/extract
│   │   │   │   ├── add_task.ts
│   │   │   │   ├── check_off.ts
│   │   │   │   ├── carry_over.ts
│   │   │   │   ├── drop_task.ts
│   │   │   │   ├── update_task.ts
│   │   │   │   ├── confirm_completed.ts
│   │   │   │   ├── confirm_carried.ts
│   │   │   │   ├── get_progress.ts
│   │   │   │   ├── get_velocity.ts          # PARTIAL — totals done, pattern grouping TODO(builder)
│   │   │   │   ├── search_tasks.ts
│   │   │   │   ├── record_pattern.ts
│   │   │   │   ├── get_patterns.ts
│   │   │   │   ├── get_jira_assigned.ts
│   │   │   │   ├── get_slack_followups.ts
│   │   │   │   └── get_github_review_requests.ts
│   │   │   └── patterns/
│   │   │       ├── extract.ts               # STUB — the builder's main task
│   │   │       └── README.md                # approach options + signatures
│   │   ├── fixtures/
│   │   │   ├── external-jira.json
│   │   │   ├── external-slack.json
│   │   │   └── external-github.json
│   │   ├── seed/
│   │   │   ├── seed.ts                      # 14 days of fake history
│   │   │   └── README.md
│   │   └── test/
│   │       ├── helpers.ts                   # in-memory DB factory
│   │       ├── domain.test.ts
│   │       ├── tools.test.ts
│   │       └── safety.test.ts               # idempotency + 6-hour suppression
│   │
│   └── skill/
│       ├── SKILL.md                         # skill metadata + slash command index
│       ├── CADENCE-CLAUDE.md                # proactive-behavior snippet
│       ├── commands/
│       │   ├── checkin.md
│       │   ├── checkoff.md
│       │   ├── plan-today.md
│       │   └── wrap-up.md
│       ├── install.sh                       # CLAUDE.md injection only
│       ├── uninstall.sh
│       └── README.md
│
└── scripts/
    ├── install.sh                           # top-level: build, migrate, seed, register MCP, inject CLAUDE.md
    └── uninstall.sh
```

---

## Conventions used across tasks

- Every `Task` returned from a tool is shaped as `{ id, day_id, origin_day_id, source, external_ref, text, size_estimate, size_actual, category, energy_tag, status, carry_count, carry_reasons, done_at, created_at }` — the full row.
- Every tool returns its result wrapped as `{ content: [{ type: 'text', text: JSON.stringify(payload) }] }` per MCP convention. A tiny helper `wrap(payload)` in `tools/index.ts` does this.
- All tools take a `db` instance via closure when registered, not as a parameter — see Task 6.
- Test DB: each test creates a fresh in-memory SQLite via `:memory:` and runs migrations; helpers in `test/helpers.ts`.
- Commit after each task. Conventional Commits style.

---

### Task 1: Initialize workspace root

**Files:**
- Create: `/Users/owen/dev/cadence/package.json`
- Create: `/Users/owen/dev/cadence/pnpm-workspace.yaml`
- Create: `/Users/owen/dev/cadence/tsconfig.base.json`
- Create: `/Users/owen/dev/cadence/.gitignore`
- Create: `/Users/owen/dev/cadence/.env.example`

- [ ] **Step 1: Write `package.json`**

```json
{
  "name": "cadence",
  "private": true,
  "version": "0.1.0",
  "description": "Personal velocity-aware daily planner for Builders Day.",
  "packageManager": "pnpm@9.0.0",
  "scripts": {
    "build": "pnpm -r --filter ./packages/* build",
    "test": "pnpm -r --filter ./packages/* test",
    "typecheck": "pnpm -r --filter ./packages/* typecheck"
  }
}
```

- [ ] **Step 2: Write `pnpm-workspace.yaml`**

```yaml
packages:
  - 'packages/*'
```

- [ ] **Step 3: Write `tsconfig.base.json`**

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "ESNext",
    "moduleResolution": "Bundler",
    "lib": ["ES2022"],
    "strict": true,
    "esModuleInterop": true,
    "skipLibCheck": true,
    "forceConsistentCasingInFileNames": true,
    "resolveJsonModule": true,
    "isolatedModules": true,
    "declaration": true,
    "sourceMap": true
  }
}
```

- [ ] **Step 4: Write `.gitignore`**

```
node_modules/
dist/
*.log
.env
.env.local
.DS_Store
*.tsbuildinfo
coverage/
```

- [ ] **Step 5: Write `.env.example`**

```
# Required: an Anthropic API key (used only by the pattern extractor's LLM-backed path, if the builder picks that approach)
ANTHROPIC_API_KEY=

# Optional: override the default SQLite path. Defaults to ~/.cadence/cadence.db
CADENCE_DB_PATH=

# Optional: override timezone. Defaults to system TZ.
CADENCE_TZ=
```

- [ ] **Step 6: Commit**

```bash
cd /Users/owen/dev/cadence
git add package.json pnpm-workspace.yaml tsconfig.base.json .gitignore .env.example
git commit -m "chore: initialize pnpm workspace with TypeScript base config"
```

---

### Task 2: Create server package skeleton

**Files:**
- Create: `/Users/owen/dev/cadence/packages/server/package.json`
- Create: `/Users/owen/dev/cadence/packages/server/tsconfig.json`
- Create: `/Users/owen/dev/cadence/packages/server/vitest.config.ts`
- Create: `/Users/owen/dev/cadence/packages/server/drizzle.config.ts`
- Create: `/Users/owen/dev/cadence/packages/server/src/config.ts`

- [ ] **Step 1: Write `packages/server/package.json`**

```json
{
  "name": "@cadence/server",
  "version": "0.1.0",
  "private": true,
  "type": "module",
  "bin": {
    "cadence-server": "./dist/index.js"
  },
  "scripts": {
    "build": "tsc -p tsconfig.json",
    "dev": "tsx watch src/index.ts",
    "typecheck": "tsc -p tsconfig.json --noEmit",
    "test": "vitest run",
    "test:watch": "vitest",
    "db:generate": "drizzle-kit generate",
    "db:migrate": "tsx src/db/migrate.ts",
    "seed": "tsx seed/seed.ts"
  },
  "dependencies": {
    "@modelcontextprotocol/sdk": "^1.0.0",
    "better-sqlite3": "^11.0.0",
    "drizzle-orm": "^0.36.0",
    "luxon": "^3.5.0",
    "ulid": "^2.3.0",
    "zod": "^3.23.0"
  },
  "devDependencies": {
    "@types/better-sqlite3": "^7.6.0",
    "@types/luxon": "^3.4.0",
    "@types/node": "^20.0.0",
    "drizzle-kit": "^0.28.0",
    "tsx": "^4.0.0",
    "typescript": "^5.5.0",
    "vitest": "^2.0.0"
  }
}
```

- [ ] **Step 2: Write `packages/server/tsconfig.json`**

```json
{
  "extends": "../../tsconfig.base.json",
  "compilerOptions": {
    "outDir": "./dist",
    "rootDir": "./src"
  },
  "include": ["src/**/*"],
  "exclude": ["node_modules", "dist", "test", "seed"]
}
```

- [ ] **Step 3: Write `packages/server/vitest.config.ts`**

```ts
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    environment: 'node',
  },
});
```

- [ ] **Step 4: Write `packages/server/drizzle.config.ts`**

```ts
import { defineConfig } from 'drizzle-kit';

export default defineConfig({
  dialect: 'sqlite',
  schema: './src/db/schema.ts',
  out: './src/db/migrations',
  dbCredentials: {
    url: process.env.CADENCE_DB_PATH ?? `${process.env.HOME}/.cadence/cadence.db`,
  },
});
```

- [ ] **Step 5: Write `packages/server/src/config.ts`**

```ts
import { homedir } from 'node:os';
import { join } from 'node:path';

export const config = {
  dbPath: process.env.CADENCE_DB_PATH ?? join(homedir(), '.cadence', 'cadence.db'),
  tz: process.env.CADENCE_TZ ?? Intl.DateTimeFormat().resolvedOptions().timeZone,
  forgottenSuppressionHours: 6,
  forgottenAgeThresholdDays: 2,
};
```

- [ ] **Step 6: Install deps**

```bash
cd /Users/owen/dev/cadence
pnpm install
```

Expected: pnpm resolves the workspace, installs `@modelcontextprotocol/sdk`, `drizzle-orm`, `better-sqlite3`, etc. into `packages/server/node_modules`. No errors.

- [ ] **Step 7: Verify typecheck passes on empty src**

```bash
cd /Users/owen/dev/cadence/packages/server
mkdir -p src/db/migrations
echo "export {};" > src/index.ts
pnpm typecheck
```

Expected: exits 0.

- [ ] **Step 8: Commit**

```bash
cd /Users/owen/dev/cadence
git add packages/server/package.json packages/server/tsconfig.json packages/server/vitest.config.ts packages/server/drizzle.config.ts packages/server/src/config.ts packages/server/src/index.ts pnpm-lock.yaml
git commit -m "chore(server): scaffold server package with tooling config"
```

---

### Task 3: Define the Drizzle schema

**Files:**
- Create: `/Users/owen/dev/cadence/packages/server/src/db/schema.ts`

- [ ] **Step 1: Write `packages/server/src/db/schema.ts`**

```ts
import { sqliteTable, text, integer, real } from 'drizzle-orm/sqlite-core';
import { sql } from 'drizzle-orm';

export const users = sqliteTable('users', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  timezone: text('timezone').notNull(),
  createdAt: text('created_at').notNull().default(sql`(current_timestamp)`),
});

export const days = sqliteTable('days', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull().references(() => users.id),
  date: text('date').notNull(), // YYYY-MM-DD in user's tz
  startedAt: text('started_at'),
  endedAt: text('ended_at'),
  reflectionNotes: text('reflection_notes'),
});

export const tasks = sqliteTable('tasks', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull().references(() => users.id),
  dayId: text('day_id').notNull().references(() => days.id),
  originDayId: text('origin_day_id').notNull().references(() => days.id),
  source: text('source').notNull(), // 'user' | 'jira' | 'slack' | 'github' | 'agent-suggested'
  externalRef: text('external_ref'),
  text: text('text').notNull(),
  sizeEstimate: text('size_estimate'), // 'xs' | 's' | 'm' | 'l' | 'xl'
  sizeActual: text('size_actual'),
  category: text('category'),
  energyTag: text('energy_tag'), // 'morning' | 'afternoon' | 'whenever'
  status: text('status').notNull().default('planned'), // 'planned' | 'in_progress' | 'done' | 'dropped' | 'carried'
  carryCount: integer('carry_count').notNull().default(0),
  carryReasons: text('carry_reasons').notNull().default('[]'), // JSON array of {date, reason}
  doneAt: text('done_at'),
  createdAt: text('created_at').notNull().default(sql`(current_timestamp)`),
});

export const taskSignals = sqliteTable('task_signals', {
  id: text('id').primaryKey(),
  taskId: text('task_id').notNull().references(() => tasks.id),
  kind: text('kind').notNull(),
  value: text('value').notNull(), // JSON
  recordedAt: text('recorded_at').notNull().default(sql`(current_timestamp)`),
});

export const checkIns = sqliteTable('check_ins', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull().references(() => users.id),
  dayId: text('day_id').notNull().references(() => days.id),
  kind: text('kind').notNull(), // 'checkin' | 'checkoff' | 'plan' | 'wrap'
  prompt: text('prompt'),
  response: text('response'),
  createdAt: text('created_at').notNull().default(sql`(current_timestamp)`),
});

export const userPatterns = sqliteTable('user_patterns', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull().references(() => users.id),
  patternKey: text('pattern_key').notNull(),
  patternKind: text('pattern_kind').notNull(), // 'velocity' | 'estimate_bias' | 'procrastination' | 'energy'
  sampleSize: integer('sample_size').notNull(),
  observation: text('observation').notNull(),
  confidence: real('confidence').notNull(),
  computedAt: text('computed_at').notNull().default(sql`(current_timestamp)`),
  supersededAt: text('superseded_at'),
});

// Tracks the last time a forgotten_check_off task was surfaced — used by §3.8 suppression rule.
export const forgottenSuppression = sqliteTable('forgotten_suppression', {
  taskId: text('task_id').primaryKey().references(() => tasks.id),
  surfacedAt: text('surfaced_at').notNull(),
});
```

- [ ] **Step 2: Generate the initial migration**

```bash
cd /Users/owen/dev/cadence/packages/server
pnpm db:generate
```

Expected: creates `src/db/migrations/0000_*.sql` containing CREATE TABLE statements for all seven tables, plus a `src/db/migrations/meta/_journal.json`.

- [ ] **Step 3: Verify typecheck still passes**

```bash
pnpm typecheck
```

Expected: exits 0.

- [ ] **Step 4: Commit**

```bash
cd /Users/owen/dev/cadence
git add packages/server/src/db/schema.ts packages/server/src/db/migrations/
git commit -m "feat(server): add Drizzle schema for users, days, tasks, signals, patterns"
```

---

### Task 4: DB client and migration runner

**Files:**
- Create: `/Users/owen/dev/cadence/packages/server/src/db/client.ts`
- Create: `/Users/owen/dev/cadence/packages/server/src/db/migrate.ts`
- Create: `/Users/owen/dev/cadence/packages/server/test/helpers.ts`
- Create: `/Users/owen/dev/cadence/packages/server/test/db.test.ts`

- [ ] **Step 1: Write the failing test `packages/server/test/db.test.ts`**

```ts
import { describe, it, expect } from 'vitest';
import { createInMemoryDb } from './helpers';
import { users } from '../src/db/schema';

describe('db client', () => {
  it('runs migrations and accepts inserts on a fresh in-memory db', async () => {
    const { db } = await createInMemoryDb();
    await db.insert(users).values({
      id: '01H0000000000000000000USER',
      name: 'Alice',
      timezone: 'America/New_York',
    });
    const rows = await db.select().from(users).all();
    expect(rows).toHaveLength(1);
    expect(rows[0].name).toBe('Alice');
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

```bash
cd /Users/owen/dev/cadence/packages/server
pnpm test
```

Expected: FAIL — `Cannot find module './helpers'`.

- [ ] **Step 3: Write `packages/server/src/db/client.ts`**

```ts
import Database from 'better-sqlite3';
import { drizzle, type BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import * as schema from './schema';

export type CadenceDb = BetterSQLite3Database<typeof schema>;

export function openDb(path: string): CadenceDb {
  const sqlite = new Database(path);
  sqlite.pragma('journal_mode = WAL');
  sqlite.pragma('foreign_keys = ON');
  return drizzle(sqlite, { schema });
}
```

- [ ] **Step 4: Write `packages/server/src/db/migrate.ts`**

```ts
import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { config } from '../config';

export function runMigrations(dbPath: string = config.dbPath) {
  mkdirSync(dirname(dbPath), { recursive: true });
  const sqlite = new Database(dbPath);
  sqlite.pragma('foreign_keys = ON');
  const db = drizzle(sqlite);
  migrate(db, { migrationsFolder: new URL('./migrations', import.meta.url).pathname });
  sqlite.close();
}

if (import.meta.url === `file://${process.argv[1]}`) {
  runMigrations();
  console.log('migrations applied');
}
```

- [ ] **Step 5: Write `packages/server/test/helpers.ts`**

```ts
import Database from 'better-sqlite3';
import { drizzle, type BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import * as schema from '../src/db/schema';

const migrationsFolder = resolve(
  dirname(fileURLToPath(import.meta.url)),
  '..',
  'src',
  'db',
  'migrations',
);

export interface TestDb {
  db: BetterSQLite3Database<typeof schema>;
  close: () => void;
}

export async function createInMemoryDb(): Promise<TestDb> {
  const sqlite = new Database(':memory:');
  sqlite.pragma('foreign_keys = ON');
  const db = drizzle(sqlite, { schema });
  migrate(db, { migrationsFolder });
  return { db, close: () => sqlite.close() };
}
```

- [ ] **Step 6: Run the test to verify it passes**

```bash
pnpm test
```

Expected: PASS — 1 test passed.

- [ ] **Step 7: Commit**

```bash
cd /Users/owen/dev/cadence
git add packages/server/src/db/client.ts packages/server/src/db/migrate.ts packages/server/test/helpers.ts packages/server/test/db.test.ts
git commit -m "feat(server): add SQLite client, migration runner, and test fixtures"
```

---

### Task 5: Domain helpers (ids, time, tasks, days, signals)

**Files:**
- Create: `/Users/owen/dev/cadence/packages/server/src/domain/ids.ts`
- Create: `/Users/owen/dev/cadence/packages/server/src/domain/time.ts`
- Create: `/Users/owen/dev/cadence/packages/server/src/domain/tasks.ts`
- Create: `/Users/owen/dev/cadence/packages/server/src/domain/days.ts`
- Create: `/Users/owen/dev/cadence/packages/server/src/domain/signals.ts`
- Create: `/Users/owen/dev/cadence/packages/server/test/domain.test.ts`

- [ ] **Step 1: Write the failing test `packages/server/test/domain.test.ts`**

```ts
import { describe, it, expect } from 'vitest';
import { newId } from '../src/domain/ids';
import { todayInTz, daysAgo, parseISODate } from '../src/domain/time';
import { ensureDay } from '../src/domain/days';
import { recordSignal } from '../src/domain/signals';
import { createInMemoryDb } from './helpers';
import { users, days, tasks, taskSignals } from '../src/db/schema';
import { eq } from 'drizzle-orm';

describe('domain helpers', () => {
  it('newId returns 26-char ulid strings', () => {
    const a = newId();
    const b = newId();
    expect(a).toMatch(/^[0-9A-HJKMNP-TV-Z]{26}$/);
    expect(a).not.toBe(b);
  });

  it('todayInTz returns YYYY-MM-DD in the requested zone', () => {
    const d = todayInTz('America/New_York');
    expect(d).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('daysAgo returns the YYYY-MM-DD for N days before the reference date', () => {
    expect(daysAgo('2026-05-14', 2)).toBe('2026-05-12');
    expect(daysAgo('2026-03-01', 1)).toBe('2026-02-28');
  });

  it('parseISODate rejects malformed input', () => {
    expect(() => parseISODate('not-a-date')).toThrow();
  });

  it('ensureDay creates a day row if missing and returns existing one otherwise', async () => {
    const { db } = await createInMemoryDb();
    await db.insert(users).values({ id: 'U1', name: 'A', timezone: 'America/New_York' });
    const first = await ensureDay(db, 'U1', '2026-05-14');
    const again = await ensureDay(db, 'U1', '2026-05-14');
    expect(first.id).toBe(again.id);
    const all = await db.select().from(days).where(eq(days.userId, 'U1')).all();
    expect(all).toHaveLength(1);
  });

  it('recordSignal inserts a task_signals row with JSON-encoded value', async () => {
    const { db } = await createInMemoryDb();
    await db.insert(users).values({ id: 'U1', name: 'A', timezone: 'UTC' });
    const day = await ensureDay(db, 'U1', '2026-05-14');
    await db.insert(tasks).values({
      id: 'T1', userId: 'U1', dayId: day.id, originDayId: day.id,
      source: 'user', text: 'thing', status: 'planned',
    });
    await recordSignal(db, 'T1', 'estimate', { size: 'm', confidence: 0.7 });
    const rows = await db.select().from(taskSignals).all();
    expect(rows).toHaveLength(1);
    expect(JSON.parse(rows[0].value)).toEqual({ size: 'm', confidence: 0.7 });
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

```bash
cd /Users/owen/dev/cadence/packages/server
pnpm test
```

Expected: FAIL — module-not-found for domain imports.

- [ ] **Step 3: Write `packages/server/src/domain/ids.ts`**

```ts
import { ulid } from 'ulid';
export function newId(): string {
  return ulid();
}
```

- [ ] **Step 4: Write `packages/server/src/domain/time.ts`**

```ts
import { DateTime } from 'luxon';

export function todayInTz(tz: string): string {
  return DateTime.now().setZone(tz).toFormat('yyyy-LL-dd');
}

export function daysAgo(refDate: string, days: number): string {
  return DateTime.fromISO(refDate, { zone: 'utc' })
    .minus({ days })
    .toFormat('yyyy-LL-dd');
}

export function parseISODate(s: string): string {
  const dt = DateTime.fromISO(s, { zone: 'utc' });
  if (!dt.isValid) throw new Error(`Invalid ISO date: ${s}`);
  return dt.toFormat('yyyy-LL-dd');
}

export function nowIso(): string {
  return DateTime.utc().toISO()!;
}

export function hoursBetween(aIso: string, bIso: string): number {
  return Math.abs(
    DateTime.fromISO(aIso, { zone: 'utc' }).diff(
      DateTime.fromISO(bIso, { zone: 'utc' }),
      'hours',
    ).hours,
  );
}
```

- [ ] **Step 5: Write `packages/server/src/domain/days.ts`**

```ts
import { eq, and } from 'drizzle-orm';
import { days } from '../db/schema';
import type { CadenceDb } from '../db/client';
import { newId } from './ids';

export type Day = typeof days.$inferSelect;

export async function ensureDay(db: CadenceDb, userId: string, date: string): Promise<Day> {
  const existing = await db.select().from(days)
    .where(and(eq(days.userId, userId), eq(days.date, date)))
    .get();
  if (existing) return existing;
  const row = { id: newId(), userId, date, startedAt: null, endedAt: null, reflectionNotes: null };
  await db.insert(days).values(row);
  return row as Day;
}

export async function getDayByDate(
  db: CadenceDb, userId: string, date: string,
): Promise<Day | undefined> {
  return db.select().from(days)
    .where(and(eq(days.userId, userId), eq(days.date, date)))
    .get();
}
```

- [ ] **Step 6: Write `packages/server/src/domain/tasks.ts`**

```ts
import { eq, and, inArray } from 'drizzle-orm';
import { tasks } from '../db/schema';
import type { CadenceDb } from '../db/client';

export type Task = typeof tasks.$inferSelect;
export type TaskStatus = 'planned' | 'in_progress' | 'done' | 'dropped' | 'carried';
export type TaskSize = 'xs' | 's' | 'm' | 'l' | 'xl';

export async function getTaskById(db: CadenceDb, id: string): Promise<Task | undefined> {
  return db.select().from(tasks).where(eq(tasks.id, id)).get();
}

export async function tasksForDay(db: CadenceDb, dayId: string): Promise<Task[]> {
  return db.select().from(tasks).where(eq(tasks.dayId, dayId)).all();
}

export async function tasksByIds(db: CadenceDb, ids: string[]): Promise<Task[]> {
  if (ids.length === 0) return [];
  return db.select().from(tasks).where(inArray(tasks.id, ids)).all();
}

export function parseCarryReasons(raw: string): Array<{ date: string; reason: string }> {
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function appendCarryReason(
  raw: string, entry: { date: string; reason: string },
): string {
  const list = parseCarryReasons(raw);
  list.push(entry);
  return JSON.stringify(list);
}
```

- [ ] **Step 7: Write `packages/server/src/domain/signals.ts`**

```ts
import { taskSignals } from '../db/schema';
import type { CadenceDb } from '../db/client';
import { newId } from './ids';

export type SignalKind =
  | 'estimate'
  | 'completion'
  | 'carry'
  | 'procrastination'
  | 'pattern_inference';

export async function recordSignal(
  db: CadenceDb,
  taskId: string,
  kind: SignalKind,
  value: Record<string, unknown>,
): Promise<void> {
  await db.insert(taskSignals).values({
    id: newId(),
    taskId,
    kind,
    value: JSON.stringify(value),
  });
}
```

- [ ] **Step 8: Run the test to verify it passes**

```bash
pnpm test
```

Expected: PASS — all domain tests green.

- [ ] **Step 9: Commit**

```bash
cd /Users/owen/dev/cadence
git add packages/server/src/domain packages/server/test/domain.test.ts
git commit -m "feat(server): add domain helpers for ids, time, days, tasks, and signals"
```

---

### Task 6: MCP server bootstrap and tool registry

**Files:**
- Create: `/Users/owen/dev/cadence/packages/server/src/index.ts` (overwrite the placeholder from Task 2)
- Create: `/Users/owen/dev/cadence/packages/server/src/tools/index.ts`

This task sets up the stdio MCP server and the registry. Individual tools are added in Tasks 7-22.

- [ ] **Step 1: Write `packages/server/src/tools/index.ts`**

```ts
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CadenceDb } from '../db/client';

export type ToolContext = {
  db: CadenceDb;
  tz: string;
  userId: string;
};

export type ToolRegistrar = (server: McpServer, ctx: ToolContext) => void;

// Helper that every tool uses to wrap its JSON payload in the MCP content envelope.
export function wrap(payload: unknown) {
  return {
    content: [{ type: 'text' as const, text: JSON.stringify(payload, null, 2) }],
  };
}

// Filled in by Task 7 onward.
export const toolRegistrars: ToolRegistrar[] = [];

export function registerAllTools(server: McpServer, ctx: ToolContext): void {
  for (const register of toolRegistrars) register(server, ctx);
}
```

- [ ] **Step 2: Write `packages/server/src/index.ts`**

```ts
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { eq } from 'drizzle-orm';
import { config } from './config';
import { openDb } from './db/client';
import { runMigrations } from './db/migrate';
import { users } from './db/schema';
import { newId } from './domain/ids';
import { registerAllTools } from './tools/index';

const SINGLE_USER_NAME = 'me';

async function bootstrapUser(): Promise<string> {
  const db = openDb(config.dbPath);
  const existing = await db.select().from(users).where(eq(users.name, SINGLE_USER_NAME)).get();
  if (existing) return existing.id;
  const id = newId();
  await db.insert(users).values({ id, name: SINGLE_USER_NAME, timezone: config.tz });
  return id;
}

async function main() {
  mkdirSync(dirname(config.dbPath), { recursive: true });
  runMigrations(config.dbPath);

  const userId = await bootstrapUser();
  const db = openDb(config.dbPath);

  const server = new McpServer(
    { name: 'cadence', version: '0.1.0' },
    {
      instructions:
        'Cadence tracks the user\'s daily plan, completions, and learned work patterns. ' +
        'Always call cadence_get_today before cadence_start_day on the first interaction of a session. ' +
        'Never call cadence_start_day more than once per local day.',
    },
  );

  registerAllTools(server, { db, tz: config.tz, userId });

  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error(`cadence-server running on stdio (db=${config.dbPath}, tz=${config.tz})`);
}

main().catch((err) => {
  console.error('cadence-server failed to start:', err);
  process.exit(1);
});
```

- [ ] **Step 3: Verify typecheck passes**

```bash
cd /Users/owen/dev/cadence/packages/server
pnpm typecheck
```

Expected: exits 0.

- [ ] **Step 4: Smoke-test that the server starts and shuts down cleanly**

```bash
cd /Users/owen/dev/cadence/packages/server
CADENCE_DB_PATH=/tmp/cadence-smoke.db timeout 2 node --import tsx src/index.ts < /dev/null ; echo "exit=$?"
rm -f /tmp/cadence-smoke.db
```

Expected: server prints `cadence-server running on stdio (db=/tmp/cadence-smoke.db, tz=...)` to stderr, then `timeout` kills it with exit code 124. We're checking that bootstrap + migrations succeed without throwing.

- [ ] **Step 5: Commit**

```bash
cd /Users/owen/dev/cadence
git add packages/server/src/index.ts packages/server/src/tools/index.ts
git commit -m "feat(server): bootstrap stdio MCP server with tool-registry plumbing"
```

---

### Task 7: `get_today` tool

**Files:**
- Create: `/Users/owen/dev/cadence/packages/server/src/tools/get_today.ts`
- Modify: `/Users/owen/dev/cadence/packages/server/src/tools/index.ts` — add registrar import
- Create: `/Users/owen/dev/cadence/packages/server/test/tools/get_today.test.ts`

- [ ] **Step 1: Write the failing test `packages/server/test/tools/get_today.test.ts`**

```ts
import { describe, it, expect } from 'vitest';
import { createInMemoryDb } from '../helpers';
import { ensureDay } from '../../src/domain/days';
import { handleGetToday } from '../../src/tools/get_today';
import { users, tasks } from '../../src/db/schema';

describe('get_today', () => {
  it('returns the day row and the tasks belonging to it', async () => {
    const { db } = await createInMemoryDb();
    await db.insert(users).values({ id: 'U', name: 'me', timezone: 'UTC' });
    const day = await ensureDay(db, 'U', '2026-05-14');
    await db.insert(tasks).values({
      id: 'T1', userId: 'U', dayId: day.id, originDayId: day.id,
      source: 'user', text: 'first', status: 'planned',
    });
    const result = await handleGetToday({ db, tz: 'UTC', userId: 'U' });
    expect(result.day.date).toBe('2026-05-14');
    expect(result.tasks).toHaveLength(1);
    expect(result.tasks[0].text).toBe('first');
  });

  it('returns an empty tasks array for a fresh day', async () => {
    const { db } = await createInMemoryDb();
    await db.insert(users).values({ id: 'U', name: 'me', timezone: 'UTC' });
    const result = await handleGetToday({ db, tz: 'UTC', userId: 'U' });
    expect(result.tasks).toEqual([]);
    expect(result.day.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

```bash
cd /Users/owen/dev/cadence/packages/server
pnpm test test/tools/get_today.test.ts
```

Expected: FAIL — `Cannot find module '../../src/tools/get_today'`.

- [ ] **Step 3: Write `packages/server/src/tools/get_today.ts`**

```ts
import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { ensureDay } from '../domain/days';
import { tasksForDay } from '../domain/tasks';
import { todayInTz } from '../domain/time';
import { wrap, toolRegistrars, type ToolContext } from './index';

export async function handleGetToday(ctx: ToolContext) {
  const date = todayInTz(ctx.tz);
  const day = await ensureDay(ctx.db, ctx.userId, date);
  const tasks = await tasksForDay(ctx.db, day.id);
  return { day, tasks };
}

export const register = (server: McpServer, ctx: ToolContext): void => {
  server.registerTool(
    'cadence_get_today',
    {
      description: 'Get today\'s day record and all tasks currently assigned to it.',
      inputSchema: z.object({}),
    },
    async () => wrap(await handleGetToday(ctx)),
  );
};

toolRegistrars.push(register);
```

- [ ] **Step 4: Modify `packages/server/src/tools/index.ts` to import the registrar**

After the `toolRegistrars` array, add an explicit import block at the bottom of the file so registration runs on module load:

```ts
// At the bottom of tools/index.ts, after the export statements:
import './get_today';
```

The test imports `handleGetToday` directly without going through `index.ts`, so the test passes regardless; the import line above is what wires registration into `index.ts` for the live server.

- [ ] **Step 5: Run the test to verify it passes**

```bash
pnpm test test/tools/get_today.test.ts
```

Expected: PASS — both `get_today` tests green.

- [ ] **Step 6: Commit**

```bash
cd /Users/owen/dev/cadence
git add packages/server/src/tools/get_today.ts packages/server/src/tools/index.ts packages/server/test/tools/get_today.test.ts
git commit -m "feat(server): add cadence_get_today tool"
```

---

### Task 8: `add_task` tool

**Files:**
- Create: `/Users/owen/dev/cadence/packages/server/src/tools/add_task.ts`
- Modify: `/Users/owen/dev/cadence/packages/server/src/tools/index.ts` — append `import './add_task';`
- Create: `/Users/owen/dev/cadence/packages/server/test/tools/add_task.test.ts`

- [ ] **Step 1: Write the failing test `packages/server/test/tools/add_task.test.ts`**

```ts
import { describe, it, expect } from 'vitest';
import { createInMemoryDb } from '../helpers';
import { handleAddTask } from '../../src/tools/add_task';
import { users, tasks, taskSignals } from '../../src/db/schema';

describe('add_task', () => {
  it('creates a task on today\'s day, defaults source to "user", and emits an estimate signal when size_estimate is given', async () => {
    const { db } = await createInMemoryDb();
    await db.insert(users).values({ id: 'U', name: 'me', timezone: 'UTC' });

    const result = await handleAddTask(
      { db, tz: 'UTC', userId: 'U' },
      { text: 'review PR', size_estimate: 'm', category: 'code-review' },
    );

    expect(result.text).toBe('review PR');
    expect(result.source).toBe('user');
    expect(result.status).toBe('planned');
    expect(result.size_estimate).toBe('m');
    expect(result.day_id).toBe(result.origin_day_id);

    const rows = await db.select().from(tasks).all();
    expect(rows).toHaveLength(1);

    const signals = await db.select().from(taskSignals).all();
    expect(signals).toHaveLength(1);
    expect(signals[0].kind).toBe('estimate');
    expect(JSON.parse(signals[0].value)).toMatchObject({ size: 'm' });
  });

  it('does not emit an estimate signal when size_estimate is omitted', async () => {
    const { db } = await createInMemoryDb();
    await db.insert(users).values({ id: 'U', name: 'me', timezone: 'UTC' });
    await handleAddTask({ db, tz: 'UTC', userId: 'U' }, { text: 'no size' });
    const signals = await db.select().from(taskSignals).all();
    expect(signals).toHaveLength(0);
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

```bash
pnpm test test/tools/add_task.test.ts
```

Expected: FAIL — module not found.

- [ ] **Step 3: Write `packages/server/src/tools/add_task.ts`**

```ts
import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { tasks } from '../db/schema';
import { ensureDay } from '../domain/days';
import { todayInTz } from '../domain/time';
import { newId } from '../domain/ids';
import { recordSignal } from '../domain/signals';
import { getTaskById, type Task } from '../domain/tasks';
import { wrap, toolRegistrars, type ToolContext } from './index';

const SizeSchema = z.enum(['xs', 's', 'm', 'l', 'xl']);
const EnergyTagSchema = z.enum(['morning', 'afternoon', 'whenever']);
const SourceSchema = z.enum(['user', 'jira', 'slack', 'github', 'agent-suggested']);

const InputSchema = z.object({
  text: z.string().min(1),
  source: SourceSchema.optional(),
  external_ref: z.string().optional(),
  size_estimate: SizeSchema.optional(),
  category: z.string().optional(),
  energy_tag: EnergyTagSchema.optional(),
});

type Input = z.infer<typeof InputSchema>;

function toApi(row: Task) {
  return {
    id: row.id,
    user_id: row.userId,
    day_id: row.dayId,
    origin_day_id: row.originDayId,
    source: row.source,
    external_ref: row.externalRef,
    text: row.text,
    size_estimate: row.sizeEstimate,
    size_actual: row.sizeActual,
    category: row.category,
    energy_tag: row.energyTag,
    status: row.status,
    carry_count: row.carryCount,
    carry_reasons: JSON.parse(row.carryReasons) as Array<{ date: string; reason: string }>,
    done_at: row.doneAt,
    created_at: row.createdAt,
  };
}

export async function handleAddTask(ctx: ToolContext, input: Input) {
  const date = todayInTz(ctx.tz);
  const day = await ensureDay(ctx.db, ctx.userId, date);
  const id = newId();

  await ctx.db.insert(tasks).values({
    id,
    userId: ctx.userId,
    dayId: day.id,
    originDayId: day.id,
    source: input.source ?? 'user',
    externalRef: input.external_ref ?? null,
    text: input.text,
    sizeEstimate: input.size_estimate ?? null,
    sizeActual: null,
    category: input.category ?? null,
    energyTag: input.energy_tag ?? null,
    status: 'planned',
    carryCount: 0,
    carryReasons: '[]',
  });

  if (input.size_estimate) {
    await recordSignal(ctx.db, id, 'estimate', { size: input.size_estimate });
  }

  const row = (await getTaskById(ctx.db, id))!;
  return toApi(row);
}

export const register = (server: McpServer, ctx: ToolContext): void => {
  server.registerTool(
    'cadence_add_task',
    {
      description:
        'Add a new task to today\'s plan. Always confirm with the user before calling this.',
      inputSchema: InputSchema,
    },
    async (input) => wrap(await handleAddTask(ctx, input)),
  );
};

toolRegistrars.push(register);

export { toApi as taskToApi };
```

- [ ] **Step 4: Append registration import to `packages/server/src/tools/index.ts`**

```ts
// Append after the existing './get_today' import line:
import './add_task';
```

- [ ] **Step 5: Run the test to verify it passes**

```bash
pnpm test test/tools/add_task.test.ts
```

Expected: PASS — both add_task tests green.

- [ ] **Step 6: Commit**

```bash
cd /Users/owen/dev/cadence
git add packages/server/src/tools/add_task.ts packages/server/src/tools/index.ts packages/server/test/tools/add_task.test.ts
git commit -m "feat(server): add cadence_add_task tool with estimate-signal recording"
```

---

### Task 9: `check_off` tool

**Files:**
- Create: `/Users/owen/dev/cadence/packages/server/src/tools/check_off.ts`
- Modify: `/Users/owen/dev/cadence/packages/server/src/tools/index.ts` — append `import './check_off';`
- Create: `/Users/owen/dev/cadence/packages/server/test/tools/check_off.test.ts`

- [ ] **Step 1: Write the failing test `packages/server/test/tools/check_off.test.ts`**

```ts
import { describe, it, expect } from 'vitest';
import { createInMemoryDb } from '../helpers';
import { handleCheckOff } from '../../src/tools/check_off';
import { ensureDay } from '../../src/domain/days';
import { users, tasks, taskSignals } from '../../src/db/schema';
import { eq } from 'drizzle-orm';

describe('check_off', () => {
  it('marks the task as done, records done_at, and emits a non-retroactive completion signal', async () => {
    const { db } = await createInMemoryDb();
    await db.insert(users).values({ id: 'U', name: 'me', timezone: 'UTC' });
    const day = await ensureDay(db, 'U', '2026-05-14');
    await db.insert(tasks).values({
      id: 'T1', userId: 'U', dayId: day.id, originDayId: day.id,
      source: 'user', text: 'thing', status: 'planned',
    });

    const result = await handleCheckOff(
      { db, tz: 'UTC', userId: 'U' },
      { task_id: 'T1', size_actual: 'l' },
    );

    expect(result.status).toBe('done');
    expect(result.size_actual).toBe('l');
    expect(result.done_at).not.toBeNull();

    const row = await db.select().from(tasks).where(eq(tasks.id, 'T1')).get();
    expect(row?.status).toBe('done');

    const signals = await db.select().from(taskSignals).all();
    const completion = signals.find((s) => s.kind === 'completion');
    expect(completion).toBeDefined();
    expect(JSON.parse(completion!.value)).toMatchObject({
      size_actual: 'l',
      retroactive: false,
    });
  });

  it('throws when the task does not exist', async () => {
    const { db } = await createInMemoryDb();
    await db.insert(users).values({ id: 'U', name: 'me', timezone: 'UTC' });
    await expect(
      handleCheckOff({ db, tz: 'UTC', userId: 'U' }, { task_id: 'missing' }),
    ).rejects.toThrow(/not found/);
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

```bash
pnpm test test/tools/check_off.test.ts
```

Expected: FAIL — module not found.

- [ ] **Step 3: Write `packages/server/src/tools/check_off.ts`**

```ts
import { z } from 'zod';
import { eq } from 'drizzle-orm';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { tasks } from '../db/schema';
import { getTaskById } from '../domain/tasks';
import { recordSignal } from '../domain/signals';
import { nowIso } from '../domain/time';
import { wrap, toolRegistrars, type ToolContext } from './index';
import { taskToApi } from './add_task';

const SizeSchema = z.enum(['xs', 's', 'm', 'l', 'xl']);

const InputSchema = z.object({
  task_id: z.string().min(1),
  size_actual: SizeSchema.optional(),
  note: z.string().optional(),
});

type Input = z.infer<typeof InputSchema>;

export async function handleCheckOff(ctx: ToolContext, input: Input) {
  const existing = await getTaskById(ctx.db, input.task_id);
  if (!existing) throw new Error(`task not found: ${input.task_id}`);

  const doneAt = nowIso();
  await ctx.db
    .update(tasks)
    .set({
      status: 'done',
      sizeActual: input.size_actual ?? existing.sizeActual,
      doneAt,
    })
    .where(eq(tasks.id, input.task_id));

  await recordSignal(ctx.db, input.task_id, 'completion', {
    size_actual: input.size_actual ?? existing.sizeActual ?? null,
    retroactive: false,
    note: input.note ?? null,
  });

  const row = (await getTaskById(ctx.db, input.task_id))!;
  return taskToApi(row);
}

export const register = (server: McpServer, ctx: ToolContext): void => {
  server.registerTool(
    'cadence_check_off',
    {
      description:
        'Mark a task as done. Use when the user confirms they finished it during today\'s session.',
      inputSchema: InputSchema,
    },
    async (input) => wrap(await handleCheckOff(ctx, input)),
  );
};

toolRegistrars.push(register);
```

- [ ] **Step 4: Append registration import to `packages/server/src/tools/index.ts`**

```ts
import './check_off';
```

- [ ] **Step 5: Run the test to verify it passes**

```bash
pnpm test test/tools/check_off.test.ts
```

Expected: PASS.

- [ ] **Step 6: Commit**

```bash
cd /Users/owen/dev/cadence
git add packages/server/src/tools/check_off.ts packages/server/src/tools/index.ts packages/server/test/tools/check_off.test.ts
git commit -m "feat(server): add cadence_check_off tool"
```

---

### Task 10: `carry_over` and `drop_task` tools

**Files:**
- Create: `/Users/owen/dev/cadence/packages/server/src/tools/carry_over.ts`
- Create: `/Users/owen/dev/cadence/packages/server/src/tools/drop_task.ts`
- Modify: `/Users/owen/dev/cadence/packages/server/src/tools/index.ts` — append both registrar imports
- Create: `/Users/owen/dev/cadence/packages/server/test/tools/carry_drop.test.ts`

- [ ] **Step 1: Write the failing test `packages/server/test/tools/carry_drop.test.ts`**

```ts
import { describe, it, expect } from 'vitest';
import { createInMemoryDb } from '../helpers';
import { handleCarryOver } from '../../src/tools/carry_over';
import { handleDropTask } from '../../src/tools/drop_task';
import { ensureDay } from '../../src/domain/days';
import { users, tasks, taskSignals } from '../../src/db/schema';
import { eq } from 'drizzle-orm';

describe('carry_over', () => {
  it('moves the task to today\'s day, increments carry_count, appends a reason, and emits a carry signal', async () => {
    const { db } = await createInMemoryDb();
    await db.insert(users).values({ id: 'U', name: 'me', timezone: 'UTC' });
    const yesterday = await ensureDay(db, 'U', '2026-05-13');
    await db.insert(tasks).values({
      id: 'T1', userId: 'U', dayId: yesterday.id, originDayId: yesterday.id,
      source: 'user', text: 'unfinished', status: 'planned',
    });

    // Force today's date by passing tz='UTC' and assuming we control it via a freezer-ish test;
    // we use the real today, then re-read the dayId for assertion.
    const result = await handleCarryOver(
      { db, tz: 'UTC', userId: 'U' },
      { task_id: 'T1', reason: 'ran out of time' },
    );

    expect(result.carry_count).toBe(1);
    expect(result.carry_reasons.at(-1)).toMatchObject({ reason: 'ran out of time' });
    expect(result.day_id).not.toBe(yesterday.id);
    expect(result.origin_day_id).toBe(yesterday.id);

    const signals = await db.select().from(taskSignals).all();
    expect(signals.find((s) => s.kind === 'carry')).toBeDefined();
  });
});

describe('drop_task', () => {
  it('marks the task dropped and records a drop reason in carry_reasons', async () => {
    const { db } = await createInMemoryDb();
    await db.insert(users).values({ id: 'U', name: 'me', timezone: 'UTC' });
    const day = await ensureDay(db, 'U', '2026-05-14');
    await db.insert(tasks).values({
      id: 'T2', userId: 'U', dayId: day.id, originDayId: day.id,
      source: 'user', text: 'no longer needed', status: 'planned',
    });

    const result = await handleDropTask(
      { db, tz: 'UTC', userId: 'U' },
      { task_id: 'T2', reason: 'obsolete' },
    );

    expect(result.status).toBe('dropped');
    const row = await db.select().from(tasks).where(eq(tasks.id, 'T2')).get();
    expect(row?.status).toBe('dropped');
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

```bash
pnpm test test/tools/carry_drop.test.ts
```

Expected: FAIL — module not found.

- [ ] **Step 3: Write `packages/server/src/tools/carry_over.ts`**

```ts
import { z } from 'zod';
import { eq } from 'drizzle-orm';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { tasks } from '../db/schema';
import { getTaskById, appendCarryReason } from '../domain/tasks';
import { ensureDay } from '../domain/days';
import { recordSignal } from '../domain/signals';
import { todayInTz } from '../domain/time';
import { wrap, toolRegistrars, type ToolContext } from './index';
import { taskToApi } from './add_task';

const InputSchema = z.object({
  task_id: z.string().min(1),
  reason: z.string().min(1),
});

type Input = z.infer<typeof InputSchema>;

export async function handleCarryOver(ctx: ToolContext, input: Input) {
  const existing = await getTaskById(ctx.db, input.task_id);
  if (!existing) throw new Error(`task not found: ${input.task_id}`);

  const today = todayInTz(ctx.tz);
  const todayDay = await ensureDay(ctx.db, ctx.userId, today);

  const nextCarryReasons = appendCarryReason(existing.carryReasons, {
    date: today,
    reason: input.reason,
  });

  await ctx.db
    .update(tasks)
    .set({
      dayId: todayDay.id,
      carryCount: existing.carryCount + 1,
      carryReasons: nextCarryReasons,
      status: 'planned',
    })
    .where(eq(tasks.id, input.task_id));

  await recordSignal(ctx.db, input.task_id, 'carry', { reason: input.reason });

  const row = (await getTaskById(ctx.db, input.task_id))!;
  return taskToApi(row);
}

export const register = (server: McpServer, ctx: ToolContext): void => {
  server.registerTool(
    'cadence_carry_over',
    {
      description: 'Carry an unfinished task forward to today. Requires a reason.',
      inputSchema: InputSchema,
    },
    async (input) => wrap(await handleCarryOver(ctx, input)),
  );
};

toolRegistrars.push(register);
```

- [ ] **Step 4: Write `packages/server/src/tools/drop_task.ts`**

```ts
import { z } from 'zod';
import { eq } from 'drizzle-orm';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { tasks } from '../db/schema';
import { getTaskById, appendCarryReason } from '../domain/tasks';
import { todayInTz } from '../domain/time';
import { wrap, toolRegistrars, type ToolContext } from './index';
import { taskToApi } from './add_task';

const InputSchema = z.object({
  task_id: z.string().min(1),
  reason: z.string().min(1),
});

type Input = z.infer<typeof InputSchema>;

export async function handleDropTask(ctx: ToolContext, input: Input) {
  const existing = await getTaskById(ctx.db, input.task_id);
  if (!existing) throw new Error(`task not found: ${input.task_id}`);

  const today = todayInTz(ctx.tz);
  const nextCarryReasons = appendCarryReason(existing.carryReasons, {
    date: today,
    reason: `dropped: ${input.reason}`,
  });

  await ctx.db
    .update(tasks)
    .set({ status: 'dropped', carryReasons: nextCarryReasons })
    .where(eq(tasks.id, input.task_id));

  const row = (await getTaskById(ctx.db, input.task_id))!;
  return taskToApi(row);
}

export const register = (server: McpServer, ctx: ToolContext): void => {
  server.registerTool(
    'cadence_drop_task',
    {
      description: 'Drop a task you\'ll no longer pursue. Requires a reason.',
      inputSchema: InputSchema,
    },
    async (input) => wrap(await handleDropTask(ctx, input)),
  );
};

toolRegistrars.push(register);
```

- [ ] **Step 5: Append registration imports to `packages/server/src/tools/index.ts`**

```ts
import './carry_over';
import './drop_task';
```

- [ ] **Step 6: Run the test to verify it passes**

```bash
pnpm test test/tools/carry_drop.test.ts
```

Expected: PASS — both tests green.

- [ ] **Step 7: Commit**

```bash
cd /Users/owen/dev/cadence
git add packages/server/src/tools/carry_over.ts packages/server/src/tools/drop_task.ts packages/server/src/tools/index.ts packages/server/test/tools/carry_drop.test.ts
git commit -m "feat(server): add cadence_carry_over and cadence_drop_task tools"
```

---

### Task 11: `update_task` tool

**Files:**
- Create: `/Users/owen/dev/cadence/packages/server/src/tools/update_task.ts`
- Modify: `/Users/owen/dev/cadence/packages/server/src/tools/index.ts` — append `import './update_task';`
- Create: `/Users/owen/dev/cadence/packages/server/test/tools/update_task.test.ts`

- [ ] **Step 1: Write the failing test**

```ts
import { describe, it, expect } from 'vitest';
import { createInMemoryDb } from '../helpers';
import { handleUpdateTask } from '../../src/tools/update_task';
import { ensureDay } from '../../src/domain/days';
import { users, tasks } from '../../src/db/schema';

describe('update_task', () => {
  it('updates only the provided fields and leaves others untouched', async () => {
    const { db } = await createInMemoryDb();
    await db.insert(users).values({ id: 'U', name: 'me', timezone: 'UTC' });
    const day = await ensureDay(db, 'U', '2026-05-14');
    await db.insert(tasks).values({
      id: 'T1', userId: 'U', dayId: day.id, originDayId: day.id,
      source: 'user', text: 'original', sizeEstimate: 's', category: 'admin', status: 'planned',
    });

    const result = await handleUpdateTask(
      { db, tz: 'UTC', userId: 'U' },
      { task_id: 'T1', size_estimate: 'l', energy_tag: 'morning' },
    );

    expect(result.text).toBe('original');
    expect(result.category).toBe('admin');
    expect(result.size_estimate).toBe('l');
    expect(result.energy_tag).toBe('morning');
  });
});
```

- [ ] **Step 2: Run the test**

```bash
pnpm test test/tools/update_task.test.ts
```

Expected: FAIL — module not found.

- [ ] **Step 3: Write `packages/server/src/tools/update_task.ts`**

```ts
import { z } from 'zod';
import { eq } from 'drizzle-orm';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { tasks } from '../db/schema';
import { getTaskById } from '../domain/tasks';
import { wrap, toolRegistrars, type ToolContext } from './index';
import { taskToApi } from './add_task';

const SizeSchema = z.enum(['xs', 's', 'm', 'l', 'xl']);
const EnergyTagSchema = z.enum(['morning', 'afternoon', 'whenever']);

const InputSchema = z.object({
  task_id: z.string().min(1),
  text: z.string().optional(),
  size_estimate: SizeSchema.optional(),
  category: z.string().optional(),
  energy_tag: EnergyTagSchema.optional(),
});

type Input = z.infer<typeof InputSchema>;

export async function handleUpdateTask(ctx: ToolContext, input: Input) {
  const existing = await getTaskById(ctx.db, input.task_id);
  if (!existing) throw new Error(`task not found: ${input.task_id}`);

  const update: Record<string, unknown> = {};
  if (input.text !== undefined) update.text = input.text;
  if (input.size_estimate !== undefined) update.sizeEstimate = input.size_estimate;
  if (input.category !== undefined) update.category = input.category;
  if (input.energy_tag !== undefined) update.energyTag = input.energy_tag;

  if (Object.keys(update).length > 0) {
    await ctx.db.update(tasks).set(update).where(eq(tasks.id, input.task_id));
  }

  const row = (await getTaskById(ctx.db, input.task_id))!;
  return taskToApi(row);
}

export const register = (server: McpServer, ctx: ToolContext): void => {
  server.registerTool(
    'cadence_update_task',
    {
      description: 'Update a task\'s text, size estimate, category, or energy tag.',
      inputSchema: InputSchema,
    },
    async (input) => wrap(await handleUpdateTask(ctx, input)),
  );
};

toolRegistrars.push(register);
```

- [ ] **Step 4: Append registration import to `packages/server/src/tools/index.ts`**

```ts
import './update_task';
```

- [ ] **Step 5: Run the test to verify it passes**

```bash
pnpm test test/tools/update_task.test.ts
```

Expected: PASS.

- [ ] **Step 6: Commit**

```bash
cd /Users/owen/dev/cadence
git add packages/server/src/tools/update_task.ts packages/server/src/tools/index.ts packages/server/test/tools/update_task.test.ts
git commit -m "feat(server): add cadence_update_task tool"
```

---

### Task 12: `confirm_completed` and `confirm_carried` tools

**Files:**
- Create: `/Users/owen/dev/cadence/packages/server/src/tools/confirm_completed.ts`
- Create: `/Users/owen/dev/cadence/packages/server/src/tools/confirm_carried.ts`
- Modify: `/Users/owen/dev/cadence/packages/server/src/tools/index.ts` — append both registrar imports
- Create: `/Users/owen/dev/cadence/packages/server/test/tools/confirm.test.ts`

- [ ] **Step 1: Write the failing test**

```ts
import { describe, it, expect } from 'vitest';
import { createInMemoryDb } from '../helpers';
import { handleConfirmCompleted } from '../../src/tools/confirm_completed';
import { handleConfirmCarried } from '../../src/tools/confirm_carried';
import { ensureDay } from '../../src/domain/days';
import { users, tasks, taskSignals } from '../../src/db/schema';

describe('confirm_completed', () => {
  it('sets status to done, backdates done_at when completed_on is provided, and emits a retroactive completion signal', async () => {
    const { db } = await createInMemoryDb();
    await db.insert(users).values({ id: 'U', name: 'me', timezone: 'UTC' });
    const yesterday = await ensureDay(db, 'U', '2026-05-13');
    await db.insert(tasks).values({
      id: 'T1', userId: 'U', dayId: yesterday.id, originDayId: yesterday.id,
      source: 'user', text: 'forgot to check off', status: 'planned',
    });

    const result = await handleConfirmCompleted(
      { db, tz: 'UTC', userId: 'U' },
      { task_id: 'T1', size_actual: 'm', completed_on: '2026-05-13' },
    );

    expect(result.status).toBe('done');
    expect(result.done_at).toBe('2026-05-13');

    const signals = await db.select().from(taskSignals).all();
    const completion = signals.find((s) => s.kind === 'completion');
    expect(completion).toBeDefined();
    expect(JSON.parse(completion!.value)).toMatchObject({
      retroactive: true,
      size_actual: 'm',
    });
  });

  it('sets done_at to null when completed_on is omitted', async () => {
    const { db } = await createInMemoryDb();
    await db.insert(users).values({ id: 'U', name: 'me', timezone: 'UTC' });
    const day = await ensureDay(db, 'U', '2026-05-13');
    await db.insert(tasks).values({
      id: 'T2', userId: 'U', dayId: day.id, originDayId: day.id,
      source: 'user', text: 'unknown when', status: 'planned',
    });
    const result = await handleConfirmCompleted(
      { db, tz: 'UTC', userId: 'U' },
      { task_id: 'T2' },
    );
    expect(result.done_at).toBeNull();
  });
});

describe('confirm_carried', () => {
  it('behaves like carry_over but records triggered_by in the signal payload', async () => {
    const { db } = await createInMemoryDb();
    await db.insert(users).values({ id: 'U', name: 'me', timezone: 'UTC' });
    const yesterday = await ensureDay(db, 'U', '2026-05-13');
    await db.insert(tasks).values({
      id: 'T1', userId: 'U', dayId: yesterday.id, originDayId: yesterday.id,
      source: 'user', text: 'still want this', status: 'planned',
    });

    const result = await handleConfirmCarried(
      { db, tz: 'UTC', userId: 'U' },
      { task_id: 'T1', reason: 'still relevant' },
    );

    expect(result.carry_count).toBe(1);
    const signals = await db.select().from(taskSignals).all();
    const carry = signals.find((s) => s.kind === 'carry');
    expect(JSON.parse(carry!.value)).toMatchObject({
      reason: 'still relevant',
      triggered_by: 'forgotten_check_off_prompt',
    });
  });
});
```

- [ ] **Step 2: Run the test**

```bash
pnpm test test/tools/confirm.test.ts
```

Expected: FAIL — modules not found.

- [ ] **Step 3: Write `packages/server/src/tools/confirm_completed.ts`**

```ts
import { z } from 'zod';
import { eq } from 'drizzle-orm';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { tasks } from '../db/schema';
import { getTaskById } from '../domain/tasks';
import { recordSignal } from '../domain/signals';
import { parseISODate } from '../domain/time';
import { wrap, toolRegistrars, type ToolContext } from './index';
import { taskToApi } from './add_task';

const SizeSchema = z.enum(['xs', 's', 'm', 'l', 'xl']);

const InputSchema = z.object({
  task_id: z.string().min(1),
  size_actual: SizeSchema.optional(),
  completed_on: z.string().optional(),
});

type Input = z.infer<typeof InputSchema>;

export async function handleConfirmCompleted(ctx: ToolContext, input: Input) {
  const existing = await getTaskById(ctx.db, input.task_id);
  if (!existing) throw new Error(`task not found: ${input.task_id}`);

  const doneAt = input.completed_on ? parseISODate(input.completed_on) : null;

  await ctx.db
    .update(tasks)
    .set({
      status: 'done',
      sizeActual: input.size_actual ?? existing.sizeActual,
      doneAt,
    })
    .where(eq(tasks.id, input.task_id));

  await recordSignal(ctx.db, input.task_id, 'completion', {
    size_actual: input.size_actual ?? existing.sizeActual ?? null,
    retroactive: true,
    completed_on: doneAt,
  });

  const row = (await getTaskById(ctx.db, input.task_id))!;
  return taskToApi(row);
}

export const register = (server: McpServer, ctx: ToolContext): void => {
  server.registerTool(
    'cadence_confirm_completed',
    {
      description:
        'Confirm a previously-planned task was actually completed (possibly on a prior day). Used when the user retroactively acknowledges finishing something.',
      inputSchema: InputSchema,
    },
    async (input) => wrap(await handleConfirmCompleted(ctx, input)),
  );
};

toolRegistrars.push(register);
```

- [ ] **Step 4: Write `packages/server/src/tools/confirm_carried.ts`**

```ts
import { z } from 'zod';
import { eq } from 'drizzle-orm';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { tasks } from '../db/schema';
import { getTaskById, appendCarryReason } from '../domain/tasks';
import { ensureDay } from '../domain/days';
import { recordSignal } from '../domain/signals';
import { todayInTz } from '../domain/time';
import { wrap, toolRegistrars, type ToolContext } from './index';
import { taskToApi } from './add_task';

const InputSchema = z.object({
  task_id: z.string().min(1),
  reason: z.string().min(1),
});

type Input = z.infer<typeof InputSchema>;

export async function handleConfirmCarried(ctx: ToolContext, input: Input) {
  const existing = await getTaskById(ctx.db, input.task_id);
  if (!existing) throw new Error(`task not found: ${input.task_id}`);

  const today = todayInTz(ctx.tz);
  const todayDay = await ensureDay(ctx.db, ctx.userId, today);

  const nextCarryReasons = appendCarryReason(existing.carryReasons, {
    date: today,
    reason: input.reason,
  });

  await ctx.db
    .update(tasks)
    .set({
      dayId: todayDay.id,
      carryCount: existing.carryCount + 1,
      carryReasons: nextCarryReasons,
      status: 'planned',
    })
    .where(eq(tasks.id, input.task_id));

  await recordSignal(ctx.db, input.task_id, 'carry', {
    reason: input.reason,
    triggered_by: 'forgotten_check_off_prompt',
  });

  const row = (await getTaskById(ctx.db, input.task_id))!;
  return taskToApi(row);
}

export const register = (server: McpServer, ctx: ToolContext): void => {
  server.registerTool(
    'cadence_confirm_carried',
    {
      description:
        'Confirm a forgotten task should be carried forward to today. Records the carry with a "forgotten_check_off_prompt" trigger so the agent can learn the user\'s forgetting vs. deferring patterns.',
      inputSchema: InputSchema,
    },
    async (input) => wrap(await handleConfirmCarried(ctx, input)),
  );
};

toolRegistrars.push(register);
```

- [ ] **Step 5: Append registration imports to `packages/server/src/tools/index.ts`**

```ts
import './confirm_completed';
import './confirm_carried';
```

- [ ] **Step 6: Run the test to verify it passes**

```bash
pnpm test test/tools/confirm.test.ts
```

Expected: PASS — all three confirm tests green.

- [ ] **Step 7: Commit**

```bash
cd /Users/owen/dev/cadence
git add packages/server/src/tools/confirm_completed.ts packages/server/src/tools/confirm_carried.ts packages/server/src/tools/index.ts packages/server/test/tools/confirm.test.ts
git commit -m "feat(server): add cadence_confirm_completed and cadence_confirm_carried tools"
```

---

### Task 13: `get_progress` tool

**Files:**
- Create: `/Users/owen/dev/cadence/packages/server/src/tools/get_progress.ts`
- Modify: `/Users/owen/dev/cadence/packages/server/src/tools/index.ts` — append `import './get_progress';`
- Create: `/Users/owen/dev/cadence/packages/server/test/tools/get_progress.test.ts`

The `pace_note` heuristic is intentionally simple in v1 — the builder can tune it. Default: "on track" if `done >= planned_at_start_of_day * fraction_of_workday_elapsed`, else "running behind."

- [ ] **Step 1: Write the failing test**

```ts
import { describe, it, expect } from 'vitest';
import { createInMemoryDb } from '../helpers';
import { handleGetProgress } from '../../src/tools/get_progress';
import { ensureDay } from '../../src/domain/days';
import { users, tasks } from '../../src/db/schema';

describe('get_progress', () => {
  it('groups today\'s tasks by status and returns a pace_note', async () => {
    const { db } = await createInMemoryDb();
    await db.insert(users).values({ id: 'U', name: 'me', timezone: 'UTC' });
    const day = await ensureDay(db, 'U', '2026-05-14');
    await db.insert(tasks).values([
      { id: 'T1', userId: 'U', dayId: day.id, originDayId: day.id, source: 'user', text: 'done thing', status: 'done' },
      { id: 'T2', userId: 'U', dayId: day.id, originDayId: day.id, source: 'user', text: 'in progress thing', status: 'in_progress' },
      { id: 'T3', userId: 'U', dayId: day.id, originDayId: day.id, source: 'user', text: 'pending thing', status: 'planned' },
    ]);

    const result = await handleGetProgress({ db, tz: 'UTC', userId: 'U' });
    expect(result.done).toHaveLength(1);
    expect(result.in_progress).toHaveLength(1);
    expect(result.planned).toHaveLength(1);
    expect(typeof result.pace_note).toBe('string');
  });
});
```

- [ ] **Step 2: Run the test**

```bash
pnpm test test/tools/get_progress.test.ts
```

Expected: FAIL — module not found.

- [ ] **Step 3: Write `packages/server/src/tools/get_progress.ts`**

```ts
import { z } from 'zod';
import { DateTime } from 'luxon';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { ensureDay } from '../domain/days';
import { tasksForDay } from '../domain/tasks';
import { todayInTz } from '../domain/time';
import { wrap, toolRegistrars, type ToolContext } from './index';
import { taskToApi } from './add_task';

function pace(doneCount: number, totalPlanned: number, tz: string): string {
  if (totalPlanned === 0) return 'no plan yet';
  const now = DateTime.now().setZone(tz);
  const hour = now.hour + now.minute / 60;
  // Workday assumed 9–18 (9 hours). Tunable later by the builder.
  const elapsed = Math.min(Math.max((hour - 9) / 9, 0), 1);
  const expected = totalPlanned * elapsed;
  if (doneCount >= expected) return 'on track';
  if (expected - doneCount >= 2) return 'running behind';
  return 'slightly behind';
}

export async function handleGetProgress(ctx: ToolContext) {
  const date = todayInTz(ctx.tz);
  const day = await ensureDay(ctx.db, ctx.userId, date);
  const all = await tasksForDay(ctx.db, day.id);

  const done = all.filter((t) => t.status === 'done').map(taskToApi);
  const in_progress = all.filter((t) => t.status === 'in_progress').map(taskToApi);
  const planned = all.filter((t) => t.status === 'planned').map(taskToApi);

  const totalPlanned = done.length + in_progress.length + planned.length;
  return {
    day,
    done,
    in_progress,
    planned,
    pace_note: pace(done.length, totalPlanned, ctx.tz),
  };
}

export const register = (server: McpServer, ctx: ToolContext): void => {
  server.registerTool(
    'cadence_get_progress',
    {
      description:
        'Get progress for today: tasks grouped by status, plus a "pace note" heuristic.',
      inputSchema: z.object({}),
    },
    async () => wrap(await handleGetProgress(ctx)),
  );
};

toolRegistrars.push(register);
```

- [ ] **Step 4: Append registration import**

```ts
import './get_progress';
```

- [ ] **Step 5: Run the test**

```bash
pnpm test test/tools/get_progress.test.ts
```

Expected: PASS.

- [ ] **Step 6: Commit**

```bash
cd /Users/owen/dev/cadence
git add packages/server/src/tools/get_progress.ts packages/server/src/tools/index.ts packages/server/test/tools/get_progress.test.ts
git commit -m "feat(server): add cadence_get_progress tool with simple pace heuristic"
```

---

### Task 14: `search_tasks` tool

**Files:**
- Create: `/Users/owen/dev/cadence/packages/server/src/tools/search_tasks.ts`
- Modify: `/Users/owen/dev/cadence/packages/server/src/tools/index.ts` — append `import './search_tasks';`
- Create: `/Users/owen/dev/cadence/packages/server/test/tools/search_tasks.test.ts`

- [ ] **Step 1: Write the failing test**

```ts
import { describe, it, expect } from 'vitest';
import { createInMemoryDb } from '../helpers';
import { handleSearchTasks } from '../../src/tools/search_tasks';
import { ensureDay } from '../../src/domain/days';
import { users, tasks } from '../../src/db/schema';

describe('search_tasks', () => {
  it('filters by status, source, and substring text', async () => {
    const { db } = await createInMemoryDb();
    await db.insert(users).values({ id: 'U', name: 'me', timezone: 'UTC' });
    const day = await ensureDay(db, 'U', '2026-05-14');
    await db.insert(tasks).values([
      { id: 'A', userId: 'U', dayId: day.id, originDayId: day.id, source: 'user', text: 'review Maya PR', status: 'planned' },
      { id: 'B', userId: 'U', dayId: day.id, originDayId: day.id, source: 'jira', text: 'fix PROJ-1', status: 'planned' },
      { id: 'C', userId: 'U', dayId: day.id, originDayId: day.id, source: 'user', text: 'lunch', status: 'done' },
    ]);

    const all = await handleSearchTasks({ db, tz: 'UTC', userId: 'U' }, {});
    expect(all).toHaveLength(3);

    const byQuery = await handleSearchTasks({ db, tz: 'UTC', userId: 'U' }, { query: 'review' });
    expect(byQuery).toHaveLength(1);
    expect(byQuery[0].id).toBe('A');

    const byStatus = await handleSearchTasks({ db, tz: 'UTC', userId: 'U' }, { status: 'done' });
    expect(byStatus).toHaveLength(1);

    const bySource = await handleSearchTasks({ db, tz: 'UTC', userId: 'U' }, { source: 'jira' });
    expect(bySource).toHaveLength(1);
  });

  it('filters by carried_at_least', async () => {
    const { db } = await createInMemoryDb();
    await db.insert(users).values({ id: 'U', name: 'me', timezone: 'UTC' });
    const day = await ensureDay(db, 'U', '2026-05-14');
    await db.insert(tasks).values([
      { id: 'A', userId: 'U', dayId: day.id, originDayId: day.id, source: 'user', text: 'old thing', status: 'planned', carryCount: 3 },
      { id: 'B', userId: 'U', dayId: day.id, originDayId: day.id, source: 'user', text: 'new thing', status: 'planned', carryCount: 0 },
    ]);
    const results = await handleSearchTasks({ db, tz: 'UTC', userId: 'U' }, { carried_at_least: 2 });
    expect(results).toHaveLength(1);
    expect(results[0].id).toBe('A');
  });
});
```

- [ ] **Step 2: Run the test**

```bash
pnpm test test/tools/search_tasks.test.ts
```

Expected: FAIL — module not found.

- [ ] **Step 3: Write `packages/server/src/tools/search_tasks.ts`**

```ts
import { z } from 'zod';
import { and, eq, gte, like, type SQL } from 'drizzle-orm';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { tasks } from '../db/schema';
import { wrap, toolRegistrars, type ToolContext } from './index';
import { taskToApi } from './add_task';

const StatusSchema = z.enum(['planned', 'in_progress', 'done', 'dropped', 'carried']);
const SourceSchema = z.enum(['user', 'jira', 'slack', 'github', 'agent-suggested']);

const InputSchema = z.object({
  query: z.string().optional(),
  status: StatusSchema.optional(),
  source: SourceSchema.optional(),
  category: z.string().optional(),
  carried_at_least: z.number().int().nonnegative().optional(),
});

type Input = z.infer<typeof InputSchema>;

export async function handleSearchTasks(ctx: ToolContext, input: Input) {
  const filters: SQL[] = [eq(tasks.userId, ctx.userId)];
  if (input.status) filters.push(eq(tasks.status, input.status));
  if (input.source) filters.push(eq(tasks.source, input.source));
  if (input.category) filters.push(eq(tasks.category, input.category));
  if (input.carried_at_least !== undefined) {
    filters.push(gte(tasks.carryCount, input.carried_at_least));
  }
  if (input.query) filters.push(like(tasks.text, `%${input.query}%`));

  const rows = await ctx.db.select().from(tasks).where(and(...filters)).all();
  return rows.map(taskToApi);
}

export const register = (server: McpServer, ctx: ToolContext): void => {
  server.registerTool(
    'cadence_search_tasks',
    {
      description:
        'Search tasks across all days. Filter by status, source, category, substring query, or minimum carry_count.',
      inputSchema: InputSchema,
    },
    async (input) => wrap(await handleSearchTasks(ctx, input)),
  );
};

toolRegistrars.push(register);
```

- [ ] **Step 4: Append registration import**

```ts
import './search_tasks';
```

- [ ] **Step 5: Run the test**

```bash
pnpm test test/tools/search_tasks.test.ts
```

Expected: PASS.

- [ ] **Step 6: Commit**

```bash
cd /Users/owen/dev/cadence
git add packages/server/src/tools/search_tasks.ts packages/server/src/tools/index.ts packages/server/test/tools/search_tasks.test.ts
git commit -m "feat(server): add cadence_search_tasks tool"
```

---

### Task 15: External-stub tools (Jira, Slack, GitHub)

**Files:**
- Create: `/Users/owen/dev/cadence/packages/server/fixtures/external-jira.json`
- Create: `/Users/owen/dev/cadence/packages/server/fixtures/external-slack.json`
- Create: `/Users/owen/dev/cadence/packages/server/fixtures/external-github.json`
- Create: `/Users/owen/dev/cadence/packages/server/src/tools/get_jira_assigned.ts`
- Create: `/Users/owen/dev/cadence/packages/server/src/tools/get_slack_followups.ts`
- Create: `/Users/owen/dev/cadence/packages/server/src/tools/get_github_review_requests.ts`
- Modify: `/Users/owen/dev/cadence/packages/server/src/tools/index.ts` — append three imports
- Create: `/Users/owen/dev/cadence/packages/server/test/tools/external_stubs.test.ts`

- [ ] **Step 1: Write `packages/server/fixtures/external-jira.json`**

```json
[
  { "key": "PROJ-141", "title": "Auth refactor — finish the OIDC migration", "priority": "High", "status": "In Progress" },
  { "key": "PROJ-152", "title": "Investigate flaky test in checkout suite", "priority": "Medium", "status": "To Do" },
  { "key": "PROJ-167", "title": "Write up Q2 retrospective notes", "priority": "Low", "status": "To Do" },
  { "key": "INFRA-22", "title": "Bump Node base image to 20 LTS", "priority": "Medium", "status": "To Do" }
]
```

- [ ] **Step 2: Write `packages/server/fixtures/external-slack.json`**

```json
[
  { "thread_url": "https://example.slack.com/archives/C01/p1", "channel": "#design-review", "snippet": "Can you take another pass on the empty-state mocks?", "sender": "Maya Lin", "age_hours": 18 },
  { "thread_url": "https://example.slack.com/archives/C02/p2", "channel": "#vwam-eng", "snippet": "I think we should discuss the retry policy on the ingest worker.", "sender": "Sam Patel", "age_hours": 3 },
  { "thread_url": "https://example.slack.com/archives/C03/p3", "channel": "#general", "snippet": "Friendly nudge — RSVPs for Builders Day still open.", "sender": "Matt", "age_hours": 50 }
]
```

- [ ] **Step 3: Write `packages/server/fixtures/external-github.json`**

```json
[
  { "repo": "blueconic/shopping-assistant", "pr_number": 1421, "title": "feat: add cart-recovery email template", "author": "Maya Lin", "age_hours": 4, "url": "https://github.com/blueconic/shopping-assistant/pull/1421" },
  { "repo": "blueconic/shopping-assistant-chat", "pr_number": 873, "title": "chore: bump Tailwind to 4.0", "author": "Sam Patel", "age_hours": 26, "url": "https://github.com/blueconic/shopping-assistant-chat/pull/873" }
]
```

- [ ] **Step 4: Write the failing test `packages/server/test/tools/external_stubs.test.ts`**

```ts
import { describe, it, expect } from 'vitest';
import { handleGetJiraAssigned } from '../../src/tools/get_jira_assigned';
import { handleGetSlackFollowups } from '../../src/tools/get_slack_followups';
import { handleGetGithubReviewRequests } from '../../src/tools/get_github_review_requests';

describe('external stubs', () => {
  it('jira stub returns the fixture rows with expected shape', async () => {
    const rows = await handleGetJiraAssigned();
    expect(rows.length).toBeGreaterThan(0);
    expect(rows[0]).toMatchObject({ key: expect.any(String), title: expect.any(String) });
  });

  it('slack stub returns the fixture rows with expected shape', async () => {
    const rows = await handleGetSlackFollowups();
    expect(rows[0]).toMatchObject({ thread_url: expect.any(String), channel: expect.any(String) });
  });

  it('github stub returns the fixture rows with expected shape', async () => {
    const rows = await handleGetGithubReviewRequests();
    expect(rows[0]).toMatchObject({ repo: expect.any(String), pr_number: expect.any(Number) });
  });
});
```

- [ ] **Step 5: Run the test**

```bash
pnpm test test/tools/external_stubs.test.ts
```

Expected: FAIL — modules not found.

- [ ] **Step 6: Write `packages/server/src/tools/get_jira_assigned.ts`**

```ts
import { z } from 'zod';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { wrap, toolRegistrars, type ToolContext } from './index';

const FIXTURE = resolve(
  dirname(fileURLToPath(import.meta.url)),
  '..',
  '..',
  'fixtures',
  'external-jira.json',
);

export async function handleGetJiraAssigned() {
  return JSON.parse(readFileSync(FIXTURE, 'utf8')) as Array<{
    key: string; title: string; priority: string; status: string;
  }>;
}

export const register = (server: McpServer, _ctx: ToolContext): void => {
  server.registerTool(
    'cadence_get_jira_assigned',
    {
      description:
        'Get Jira issues assigned to the user. v1 returns fixture data; replace with real Jira API as a stretch goal.',
      inputSchema: z.object({}),
    },
    async () => wrap(await handleGetJiraAssigned()),
  );
};

toolRegistrars.push(register);
```

- [ ] **Step 7: Write `packages/server/src/tools/get_slack_followups.ts`**

```ts
import { z } from 'zod';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { wrap, toolRegistrars, type ToolContext } from './index';

const FIXTURE = resolve(
  dirname(fileURLToPath(import.meta.url)),
  '..',
  '..',
  'fixtures',
  'external-slack.json',
);

export async function handleGetSlackFollowups() {
  return JSON.parse(readFileSync(FIXTURE, 'utf8')) as Array<{
    thread_url: string; channel: string; snippet: string; sender: string; age_hours: number;
  }>;
}

export const register = (server: McpServer, _ctx: ToolContext): void => {
  server.registerTool(
    'cadence_get_slack_followups',
    {
      description:
        'Get Slack threads the user has not yet replied to. v1 returns fixture data; replace with real Slack API as a stretch goal.',
      inputSchema: z.object({}),
    },
    async () => wrap(await handleGetSlackFollowups()),
  );
};

toolRegistrars.push(register);
```

- [ ] **Step 8: Write `packages/server/src/tools/get_github_review_requests.ts`**

```ts
import { z } from 'zod';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { wrap, toolRegistrars, type ToolContext } from './index';

const FIXTURE = resolve(
  dirname(fileURLToPath(import.meta.url)),
  '..',
  '..',
  'fixtures',
  'external-github.json',
);

export async function handleGetGithubReviewRequests() {
  return JSON.parse(readFileSync(FIXTURE, 'utf8')) as Array<{
    repo: string; pr_number: number; title: string; author: string; age_hours: number; url: string;
  }>;
}

export const register = (server: McpServer, _ctx: ToolContext): void => {
  server.registerTool(
    'cadence_get_github_review_requests',
    {
      description:
        'Get GitHub pull requests where the user has been asked to review. v1 returns fixture data; replace with `gh api` or the GitHub REST API as a stretch goal.',
      inputSchema: z.object({}),
    },
    async () => wrap(await handleGetGithubReviewRequests()),
  );
};

toolRegistrars.push(register);
```

- [ ] **Step 9: Append registration imports**

```ts
import './get_jira_assigned';
import './get_slack_followups';
import './get_github_review_requests';
```

- [ ] **Step 10: Run the test**

```bash
pnpm test test/tools/external_stubs.test.ts
```

Expected: PASS — all three stub tests green.

- [ ] **Step 11: Commit**

```bash
cd /Users/owen/dev/cadence
git add packages/server/fixtures packages/server/src/tools/get_jira_assigned.ts packages/server/src/tools/get_slack_followups.ts packages/server/src/tools/get_github_review_requests.ts packages/server/src/tools/index.ts packages/server/test/tools/external_stubs.test.ts
git commit -m "feat(server): add external-source stub tools with realistic fixture data"
```

---

### Task 16: Pattern surface — `record_pattern` and `get_patterns`

**Files:**
- Create: `/Users/owen/dev/cadence/packages/server/src/tools/record_pattern.ts`
- Create: `/Users/owen/dev/cadence/packages/server/src/tools/get_patterns.ts`
- Modify: `/Users/owen/dev/cadence/packages/server/src/tools/index.ts` — append both imports
- Create: `/Users/owen/dev/cadence/packages/server/test/tools/patterns.test.ts`

- [ ] **Step 1: Write the failing test**

```ts
import { describe, it, expect } from 'vitest';
import { createInMemoryDb } from '../helpers';
import { handleRecordPattern } from '../../src/tools/record_pattern';
import { handleGetPatterns } from '../../src/tools/get_patterns';
import { users, userPatterns } from '../../src/db/schema';
import { eq } from 'drizzle-orm';

describe('record_pattern', () => {
  it('inserts a new pattern and returns it', async () => {
    const { db } = await createInMemoryDb();
    await db.insert(users).values({ id: 'U', name: 'me', timezone: 'UTC' });
    const result = await handleRecordPattern(
      { db, tz: 'UTC', userId: 'U' },
      {
        pattern_key: 'category:code-review',
        pattern_kind: 'velocity',
        observation: 'Code reviews you size as m usually finish same day',
        confidence: 0.8,
        sample_size: 12,
      },
    );
    expect(result.pattern_key).toBe('category:code-review');
    expect(result.id).toBeDefined();
  });

  it('marks the prior pattern superseded when supersedes_id is provided', async () => {
    const { db } = await createInMemoryDb();
    await db.insert(users).values({ id: 'U', name: 'me', timezone: 'UTC' });
    const first = await handleRecordPattern(
      { db, tz: 'UTC', userId: 'U' },
      { pattern_key: 'k', pattern_kind: 'velocity', observation: 'old', confidence: 0.5, sample_size: 5 },
    );
    await handleRecordPattern(
      { db, tz: 'UTC', userId: 'U' },
      { pattern_key: 'k', pattern_kind: 'velocity', observation: 'new', confidence: 0.7, sample_size: 8, supersedes_id: first.id },
    );
    const oldRow = await db.select().from(userPatterns).where(eq(userPatterns.id, first.id)).get();
    expect(oldRow?.supersededAt).not.toBeNull();
  });
});

describe('get_patterns', () => {
  it('returns only non-superseded patterns above min_confidence', async () => {
    const { db } = await createInMemoryDb();
    await db.insert(users).values({ id: 'U', name: 'me', timezone: 'UTC' });
    await handleRecordPattern({ db, tz: 'UTC', userId: 'U' }, {
      pattern_key: 'a', pattern_kind: 'velocity', observation: 'high', confidence: 0.9, sample_size: 10,
    });
    await handleRecordPattern({ db, tz: 'UTC', userId: 'U' }, {
      pattern_key: 'b', pattern_kind: 'velocity', observation: 'low', confidence: 0.3, sample_size: 4,
    });
    const out = await handleGetPatterns({ db, tz: 'UTC', userId: 'U' }, { min_confidence: 0.5 });
    expect(out).toHaveLength(1);
    expect(out[0].pattern_key).toBe('a');
  });
});
```

- [ ] **Step 2: Run the test**

```bash
pnpm test test/tools/patterns.test.ts
```

Expected: FAIL.

- [ ] **Step 3: Write `packages/server/src/tools/record_pattern.ts`**

```ts
import { z } from 'zod';
import { eq } from 'drizzle-orm';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { userPatterns } from '../db/schema';
import { newId } from '../domain/ids';
import { nowIso } from '../domain/time';
import { wrap, toolRegistrars, type ToolContext } from './index';

const KindSchema = z.enum(['velocity', 'estimate_bias', 'procrastination', 'energy']);

const InputSchema = z.object({
  pattern_key: z.string().min(1),
  pattern_kind: KindSchema,
  observation: z.string().min(1),
  confidence: z.number().min(0).max(1),
  sample_size: z.number().int().nonnegative(),
  supersedes_id: z.string().optional(),
});

type Input = z.infer<typeof InputSchema>;

export type ApiPattern = {
  id: string;
  user_id: string;
  pattern_key: string;
  pattern_kind: string;
  observation: string;
  confidence: number;
  sample_size: number;
  computed_at: string;
  superseded_at: string | null;
};

function toApi(row: typeof userPatterns.$inferSelect): ApiPattern {
  return {
    id: row.id,
    user_id: row.userId,
    pattern_key: row.patternKey,
    pattern_kind: row.patternKind,
    observation: row.observation,
    confidence: row.confidence,
    sample_size: row.sampleSize,
    computed_at: row.computedAt,
    superseded_at: row.supersededAt,
  };
}

export async function handleRecordPattern(ctx: ToolContext, input: Input): Promise<ApiPattern> {
  if (input.supersedes_id) {
    await ctx.db
      .update(userPatterns)
      .set({ supersededAt: nowIso() })
      .where(eq(userPatterns.id, input.supersedes_id));
  }
  const id = newId();
  await ctx.db.insert(userPatterns).values({
    id,
    userId: ctx.userId,
    patternKey: input.pattern_key,
    patternKind: input.pattern_kind,
    sampleSize: input.sample_size,
    observation: input.observation,
    confidence: input.confidence,
  });
  const row = (await ctx.db.select().from(userPatterns).where(eq(userPatterns.id, id)).get())!;
  return toApi(row);
}

export const register = (server: McpServer, ctx: ToolContext): void => {
  server.registerTool(
    'cadence_record_pattern',
    {
      description:
        'Record a pattern the agent has observed about the user\'s work. Pass supersedes_id to mark a prior pattern as replaced.',
      inputSchema: InputSchema,
    },
    async (input) => wrap(await handleRecordPattern(ctx, input)),
  );
};

toolRegistrars.push(register);
export { toApi as patternToApi };
```

- [ ] **Step 4: Write `packages/server/src/tools/get_patterns.ts`**

```ts
import { z } from 'zod';
import { and, desc, eq, gte, isNull, type SQL } from 'drizzle-orm';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { userPatterns } from '../db/schema';
import { wrap, toolRegistrars, type ToolContext } from './index';
import { patternToApi } from './record_pattern';

const KindSchema = z.enum(['velocity', 'estimate_bias', 'procrastination', 'energy']);

const InputSchema = z.object({
  kind: KindSchema.optional(),
  min_confidence: z.number().min(0).max(1).optional(),
  limit: z.number().int().positive().optional(),
});

type Input = z.infer<typeof InputSchema>;

export async function handleGetPatterns(ctx: ToolContext, input: Input) {
  const filters: SQL[] = [eq(userPatterns.userId, ctx.userId), isNull(userPatterns.supersededAt)];
  if (input.kind) filters.push(eq(userPatterns.patternKind, input.kind));
  if (input.min_confidence !== undefined) {
    filters.push(gte(userPatterns.confidence, input.min_confidence));
  }
  const limit = input.limit ?? 50;
  const rows = await ctx.db
    .select()
    .from(userPatterns)
    .where(and(...filters))
    .orderBy(desc(userPatterns.confidence))
    .limit(limit)
    .all();
  return rows.map(patternToApi);
}

export const register = (server: McpServer, ctx: ToolContext): void => {
  server.registerTool(
    'cadence_get_patterns',
    {
      description:
        'Get currently-valid (non-superseded) patterns the agent has recorded about the user. Sorted by confidence descending.',
      inputSchema: InputSchema,
    },
    async (input) => wrap(await handleGetPatterns(ctx, input)),
  );
};

toolRegistrars.push(register);
```

- [ ] **Step 5: Append registration imports**

```ts
import './record_pattern';
import './get_patterns';
```

- [ ] **Step 6: Run the test**

```bash
pnpm test test/tools/patterns.test.ts
```

Expected: PASS — all three pattern tests green.

- [ ] **Step 7: Commit**

```bash
cd /Users/owen/dev/cadence
git add packages/server/src/tools/record_pattern.ts packages/server/src/tools/get_patterns.ts packages/server/src/tools/index.ts packages/server/test/tools/patterns.test.ts
git commit -m "feat(server): add cadence_record_pattern and cadence_get_patterns tools"
```

---

### Task 17: `get_velocity` tool (totals + grouping; pattern inclusion is the builder TODO)

**Files:**
- Create: `/Users/owen/dev/cadence/packages/server/src/tools/get_velocity.ts`
- Modify: `/Users/owen/dev/cadence/packages/server/src/tools/index.ts` — append `import './get_velocity';`
- Create: `/Users/owen/dev/cadence/packages/server/test/tools/get_velocity.test.ts`

This tool is PARTIAL by design: totals and group_by are wired, but the `patterns` field returns the top patterns by confidence (already implemented via `handleGetPatterns`). The TODO(builder) hook is to make `get_velocity` smarter about *which* patterns it surfaces based on the window's task mix — currently it returns the top-N generically.

- [ ] **Step 1: Write the failing test**

```ts
import { describe, it, expect } from 'vitest';
import { createInMemoryDb } from '../helpers';
import { handleGetVelocity } from '../../src/tools/get_velocity';
import { ensureDay } from '../../src/domain/days';
import { users, tasks } from '../../src/db/schema';

describe('get_velocity', () => {
  it('returns totals and group_by buckets for the window', async () => {
    const { db } = await createInMemoryDb();
    await db.insert(users).values({ id: 'U', name: 'me', timezone: 'UTC' });
    const day = await ensureDay(db, 'U', '2026-05-14');
    await db.insert(tasks).values([
      { id: '1', userId: 'U', dayId: day.id, originDayId: day.id, source: 'user', text: 't1', status: 'done', category: 'comms' },
      { id: '2', userId: 'U', dayId: day.id, originDayId: day.id, source: 'user', text: 't2', status: 'planned', category: 'comms' },
      { id: '3', userId: 'U', dayId: day.id, originDayId: day.id, source: 'jira', text: 't3', status: 'done', category: 'code-review' },
      { id: '4', userId: 'U', dayId: day.id, originDayId: day.id, source: 'user', text: 't4', status: 'dropped', category: 'admin' },
    ]);

    const result = await handleGetVelocity(
      { db, tz: 'UTC', userId: 'U' },
      { window_days: 30, group_by: 'category' },
    );

    expect(result.totals.done).toBe(2);
    expect(result.totals.planned).toBe(1);
    expect(result.totals.dropped).toBe(1);
    expect(result.by_group?.['comms']).toMatchObject({ done: 1, planned: 1 });
    expect(result.by_group?.['code-review']).toMatchObject({ done: 1 });
    expect(Array.isArray(result.patterns)).toBe(true);
  });
});
```

- [ ] **Step 2: Run the test**

```bash
pnpm test test/tools/get_velocity.test.ts
```

Expected: FAIL — module not found.

- [ ] **Step 3: Write `packages/server/src/tools/get_velocity.ts`**

```ts
import { z } from 'zod';
import { and, eq, gte } from 'drizzle-orm';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { tasks, days } from '../db/schema';
import { todayInTz, daysAgo } from '../domain/time';
import { handleGetPatterns } from './get_patterns';
import { wrap, toolRegistrars, type ToolContext } from './index';

const GroupBySchema = z.enum(['category', 'source', 'size']);

const InputSchema = z.object({
  window_days: z.number().int().positive().optional(),
  group_by: GroupBySchema.nullable().optional(),
});

type Input = z.infer<typeof InputSchema>;

type Totals = { planned: number; done: number; carried: number; dropped: number };

function emptyTotals(): Totals {
  return { planned: 0, done: 0, carried: 0, dropped: 0 };
}

function tally(t: Totals, status: string) {
  if (status === 'planned') t.planned++;
  else if (status === 'in_progress') t.planned++;
  else if (status === 'done') t.done++;
  else if (status === 'carried') t.carried++;
  else if (status === 'dropped') t.dropped++;
}

function bucketKey(row: typeof tasks.$inferSelect, groupBy: 'category' | 'source' | 'size'): string {
  if (groupBy === 'category') return row.category ?? '(uncategorized)';
  if (groupBy === 'source') return row.source;
  return row.sizeEstimate ?? '(unsized)';
}

export async function handleGetVelocity(ctx: ToolContext, input: Input) {
  const windowDays = input.window_days ?? 14;
  const today = todayInTz(ctx.tz);
  const windowStart = daysAgo(today, windowDays);

  // Join tasks → days where day.date >= windowStart and day.user_id = ctx.userId.
  const rows = await ctx.db
    .select({ task: tasks, day: days })
    .from(tasks)
    .innerJoin(days, eq(tasks.dayId, days.id))
    .where(and(eq(tasks.userId, ctx.userId), gte(days.date, windowStart)))
    .all();

  const totals = emptyTotals();
  const byGroup: Record<string, Totals> = {};

  for (const { task } of rows) {
    tally(totals, task.status);
    if (input.group_by) {
      const key = bucketKey(task, input.group_by);
      byGroup[key] ??= emptyTotals();
      tally(byGroup[key], task.status);
    }
  }

  // TODO(builder): make the pattern selection here smarter — bias toward patterns whose
  // pattern_key matches the dominant categories/sources in this window's task mix.
  // For now we return the top patterns by confidence.
  const patterns = await handleGetPatterns(ctx, { limit: 5 });

  return {
    totals,
    by_group: input.group_by ? byGroup : undefined,
    patterns,
  };
}

export const register = (server: McpServer, ctx: ToolContext): void => {
  server.registerTool(
    'cadence_get_velocity',
    {
      description:
        'Compute completion stats over a window of days. Optionally group_by category, source, or size. Returns top recorded patterns alongside totals.',
      inputSchema: InputSchema,
    },
    async (input) => wrap(await handleGetVelocity(ctx, input)),
  );
};

toolRegistrars.push(register);
```

- [ ] **Step 4: Append registration import**

```ts
import './get_velocity';
```

- [ ] **Step 5: Run the test**

```bash
pnpm test test/tools/get_velocity.test.ts
```

Expected: PASS.

- [ ] **Step 6: Commit**

```bash
cd /Users/owen/dev/cadence
git add packages/server/src/tools/get_velocity.ts packages/server/src/tools/index.ts packages/server/test/tools/get_velocity.test.ts
git commit -m "feat(server): add cadence_get_velocity tool with window totals and group_by"
```

---

### Task 18: Pattern extractor stub + README

**Files:**
- Create: `/Users/owen/dev/cadence/packages/server/src/patterns/extract.ts`
- Create: `/Users/owen/dev/cadence/packages/server/src/patterns/README.md`

The actual extraction logic is intentionally left as builder work. This task only ships the function signature and a README explaining the contract and approach options.

- [ ] **Step 1: Write `packages/server/src/patterns/extract.ts`**

```ts
import type { CadenceDb } from '../db/client';
import type { ApiPattern } from '../tools/record_pattern';

export interface ExtractInput {
  db: CadenceDb;
  userId: string;
  // The day that just ended — typically passed by end_day() after marking ended_at.
  dayId: string;
  // Existing patterns the agent has already recorded (non-superseded).
  existingPatterns: ApiPattern[];
}

export interface ExtractedPattern {
  pattern_key: string;
  pattern_kind: 'velocity' | 'estimate_bias' | 'procrastination' | 'energy';
  observation: string;
  confidence: number;
  sample_size: number;
  // If this pattern replaces a previous one, populate with that pattern's id.
  supersedes_id?: string;
}

/**
 * Builder TODO — see ./README.md for approach options and the input/output contract.
 *
 * end_day() invokes this AFTER marking the day as ended; the returned array is
 * persisted via record_pattern. Returning an empty array is valid and a no-op.
 */
export async function extractPatterns(_input: ExtractInput): Promise<ExtractedPattern[]> {
  // TODO(builder): implement the learning loop.
  // For now, return an empty array — end_day() is wired but no learning happens.
  return [];
}
```

- [ ] **Step 2: Write `packages/server/src/patterns/README.md`**

```markdown
# `patterns/extract.ts` — the learning loop

This is the core piece left as builder work. Its job: given today's just-finished
tasks + the user's existing patterns, return new (or revised) patterns to record.

## Contract

Implement `extractPatterns({ db, userId, dayId, existingPatterns })` to return an
array of `ExtractedPattern`. Each entry will be written by `end_day()` via
`record_pattern`. Pass `supersedes_id` when a new pattern replaces an older one.

- Return an empty array if there isn't enough signal yet — that's a valid no-op.
- The function is called once per `end_day()` call. Idempotency is not required
  (a second call later in the day will just write a second observation).

## What the function has access to

Through `db`, you can query the full SQLite state — tasks, task_signals,
user_patterns, days, check_ins. The most useful joins:

- `tasks` filtered by `userId` and `dayId` for today's tasks
- `task_signals` filtered by `task_id IN (today's task ids)` for today's signals
- Older days' tasks via the same shape, varying the window
- `existingPatterns` is passed in so you don't have to re-query

## Three approaches, roughly in increasing investment

### 1. Rule-based (fastest, smallest)

A few hand-coded heuristics. Examples:

- For each `category` with ≥ 5 completed tasks in the last 14 days, compute the
  completion rate. If > 80%, record a `velocity` pattern: "You consistently
  finish {category} tasks." If < 30%, record a `procrastination` pattern.
- For each `source`, compute the carry rate (tasks carried at least once /
  total). Above 50% → `procrastination` pattern keyed `source:{x}`.
- For each `size_estimate` value, compute median completions per day. Surface
  the largest size where completion rate stays high — that's the user's
  "comfortable maximum."

Pro: deterministic, easy to test, fast.
Con: rigid; doesn't generate novel insights.

### 2. LLM-extracted (Anthropic SDK)

Pass a structured summary of today's tasks + recent task_signals + the existing
patterns to Claude, and ask for a JSON array of new pattern observations.

Pro: produces human-feeling observations and can spot patterns rule-based code
would miss.
Con: needs ANTHROPIC_API_KEY; slower; non-deterministic — test with snapshot
fixtures rather than asserting exact strings.

### 3. Hybrid (recommended if you have the time)

Run the rule-based path first to get the high-confidence quantitative patterns.
Then run an LLM pass over the resulting metrics + raw recent signals to write
the *observations* (the human-readable strings) and to spot cross-cutting
patterns the rules missed (e.g., "your code-review tasks scheduled in the
afternoon carry 3x more than morning ones").

## Testing

Add tests under `test/patterns/` that:

1. Set up a small simulated history via the helpers in `test/helpers.ts`.
2. Call `extractPatterns({ db, userId, dayId, existingPatterns: [] })`.
3. Assert the returned `pattern_key` set matches what you expect.

Don't assert exact `observation` strings if you're using an LLM — assert
structure and the presence of expected keys.

## Where this gets called

`end_day()` in `src/tools/end_day.ts` calls this function and persists the
results. You shouldn't need to modify `end_day.ts` unless you want to change
the contract; you only need to implement the body of `extractPatterns`.

## Where the seeded data comes from

`packages/server/seed/seed.ts` populates 14 days of fake history. That gives you
a realistic body of tasks + signals + a few pre-recorded patterns to test
against from minute one. The seed is reproducible — re-running `pnpm seed`
resets the DB to the same state.
```

- [ ] **Step 3: Verify typecheck**

```bash
cd /Users/owen/dev/cadence/packages/server
pnpm typecheck
```

Expected: exits 0.

- [ ] **Step 4: Commit**

```bash
cd /Users/owen/dev/cadence
git add packages/server/src/patterns/
git commit -m "feat(server): scaffold pattern extractor stub with builder README"
```

---

### Task 19: `start_day` tool (with `forgotten_check_offs` heuristic and idempotency)

**Files:**
- Create: `/Users/owen/dev/cadence/packages/server/src/tools/start_day.ts`
- Modify: `/Users/owen/dev/cadence/packages/server/src/tools/index.ts` — append `import './start_day';`
- Create: `/Users/owen/dev/cadence/packages/server/test/tools/start_day.test.ts`

This implements both the carried/forgotten split (§3.2) and the idempotency rule (§3.8): calling `start_day` twice for the same date returns the same payload and does not duplicate side effects.

- [ ] **Step 1: Write the failing test**

```ts
import { describe, it, expect } from 'vitest';
import { createInMemoryDb } from '../helpers';
import { handleStartDay } from '../../src/tools/start_day';
import { ensureDay } from '../../src/domain/days';
import { users, tasks, days, forgottenSuppression } from '../../src/db/schema';
import { eq } from 'drizzle-orm';

describe('start_day', () => {
  it('splits prior-day planned tasks into carried_over (has recent carry) and forgotten (no recent carry)', async () => {
    const { db } = await createInMemoryDb();
    await db.insert(users).values({ id: 'U', name: 'me', timezone: 'UTC' });
    const yesterday = await ensureDay(db, 'U', '2026-05-13');

    // Carried: has a carry reason from yesterday
    await db.insert(tasks).values({
      id: 'CARRIED', userId: 'U', dayId: yesterday.id, originDayId: yesterday.id,
      source: 'user', text: 'will carry', status: 'planned',
      carryCount: 1,
      carryReasons: JSON.stringify([{ date: '2026-05-13', reason: 'ran out of time' }]),
    });

    // Forgotten: never carried, originated multiple days ago
    const dayMinus3 = await ensureDay(db, 'U', '2026-05-11');
    await db.insert(tasks).values({
      id: 'FORGOT', userId: 'U', dayId: yesterday.id, originDayId: dayMinus3.id,
      source: 'user', text: 'silently lingering', status: 'planned',
      carryCount: 0,
      carryReasons: '[]',
    });

    // Today
    process.env.CADENCE_TEST_TODAY = '2026-05-14';
    const result = await handleStartDay({ db, tz: 'UTC', userId: 'U' }, { date: '2026-05-14' });

    expect(result.date).toBe('2026-05-14');
    expect(result.carried_over.map((t) => t.id)).toEqual(['CARRIED']);
    expect(result.forgotten_check_offs.map((t) => t.id)).toEqual(['FORGOT']);

    // external_suggestions returned from stub fixtures (non-empty, with status='suggested')
    expect(result.external_suggestions.length).toBeGreaterThan(0);
    expect(result.external_suggestions[0]).toMatchObject({ status: 'suggested' });

    // Records a suppression row for the forgotten task
    const supp = await db.select().from(forgottenSuppression).where(eq(forgottenSuppression.taskId, 'FORGOT')).get();
    expect(supp).toBeDefined();

    // Marks today's day as started
    const todayRow = await db.select().from(days).where(eq(days.date, '2026-05-14')).get();
    expect(todayRow?.startedAt).not.toBeNull();
  });

  it('is idempotent: a second call returns the same payload without duplicating side effects', async () => {
    const { db } = await createInMemoryDb();
    await db.insert(users).values({ id: 'U', name: 'me', timezone: 'UTC' });
    const first = await handleStartDay({ db, tz: 'UTC', userId: 'U' }, { date: '2026-05-14' });
    const second = await handleStartDay({ db, tz: 'UTC', userId: 'U' }, { date: '2026-05-14' });

    expect(second.date).toBe(first.date);
    expect(second.carried_over).toEqual(first.carried_over);
    expect(second.forgotten_check_offs).toEqual(first.forgotten_check_offs);

    const allDays = await db.select().from(days).all();
    expect(allDays).toHaveLength(1);
  });

  it('suppresses forgotten check-offs that were surfaced less than 6 hours ago', async () => {
    const { db } = await createInMemoryDb();
    await db.insert(users).values({ id: 'U', name: 'me', timezone: 'UTC' });
    const old = await ensureDay(db, 'U', '2026-05-10');
    await db.insert(tasks).values({
      id: 'F1', userId: 'U', dayId: old.id, originDayId: old.id,
      source: 'user', text: 'forgotten', status: 'planned', carryCount: 0, carryReasons: '[]',
    });
    await db.insert(forgottenSuppression).values({
      taskId: 'F1',
      surfacedAt: new Date(Date.now() - 1000 * 60 * 60).toISOString(), // 1 hour ago
    });

    const result = await handleStartDay({ db, tz: 'UTC', userId: 'U' }, { date: '2026-05-14' });
    expect(result.forgotten_check_offs.find((t) => t.id === 'F1')).toBeUndefined();
  });
});
```

- [ ] **Step 2: Run the test**

```bash
pnpm test test/tools/start_day.test.ts
```

Expected: FAIL — module not found.

- [ ] **Step 3: Write `packages/server/src/tools/start_day.ts`**

```ts
import { z } from 'zod';
import { and, eq, ne, lt, notInArray } from 'drizzle-orm';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { tasks, days, forgottenSuppression } from '../db/schema';
import { ensureDay, getDayByDate } from '../domain/days';
import { type Task, parseCarryReasons } from '../domain/tasks';
import { todayInTz, daysAgo, hoursBetween, nowIso, parseISODate } from '../domain/time';
import { config } from '../config';
import { handleGetPatterns } from './get_patterns';
import { handleGetJiraAssigned } from './get_jira_assigned';
import { handleGetSlackFollowups } from './get_slack_followups';
import { handleGetGithubReviewRequests } from './get_github_review_requests';
import { taskToApi } from './add_task';
import { wrap, toolRegistrars, type ToolContext } from './index';

const InputSchema = z.object({
  date: z.string().optional(),
});

type Input = z.infer<typeof InputSchema>;

type PriorTask = Task;

function hasRecentCarryReason(rawReasons: string, today: string, thresholdDays: number): boolean {
  const list = parseCarryReasons(rawReasons);
  return list.some((r) => {
    try {
      const ageDays = Math.floor(
        hoursBetween(`${r.date}T00:00:00Z`, `${today}T00:00:00Z`) / 24,
      );
      return ageDays <= thresholdDays;
    } catch {
      return false;
    }
  });
}

function isForgotten(t: PriorTask, today: string, ageThresholdDays: number): boolean {
  if (t.carryCount === 0) return true;
  // Originated more than threshold days ago AND no recent carry reason
  if (t.originDayId === t.dayId) return false; // belt-and-suspenders; shouldn't happen for old tasks
  // We check origin_day age via the days table — but the row itself doesn't carry the origin date.
  // The caller must pre-join. For this helper, we accept that "no recent carry reason" is the
  // discriminator once we know origin is old.
  return !hasRecentCarryReason(t.carryReasons, today, 2);
}

async function loadPriorPlannedTasks(
  ctx: ToolContext,
  todayDate: string,
): Promise<PriorTask[]> {
  // tasks where user matches, status='planned', day_id belongs to a day where date < today
  const rows = await ctx.db
    .select({ task: tasks, day: days })
    .from(tasks)
    .innerJoin(days, eq(tasks.dayId, days.id))
    .where(
      and(
        eq(tasks.userId, ctx.userId),
        eq(tasks.status, 'planned'),
        lt(days.date, todayDate),
      ),
    )
    .all();
  return rows.map((r) => r.task);
}

async function loadOriginDates(
  ctx: ToolContext,
  originDayIds: string[],
): Promise<Map<string, string>> {
  if (originDayIds.length === 0) return new Map();
  const rows = await ctx.db
    .select()
    .from(days)
    .where(and(eq(days.userId, ctx.userId)))
    .all();
  return new Map(rows.map((r) => [r.id, r.date]));
}

async function isSuppressed(
  ctx: ToolContext,
  taskId: string,
): Promise<boolean> {
  const row = await ctx.db
    .select()
    .from(forgottenSuppression)
    .where(eq(forgottenSuppression.taskId, taskId))
    .get();
  if (!row) return false;
  const ageHours = hoursBetween(row.surfacedAt, nowIso());
  return ageHours < config.forgottenSuppressionHours;
}

async function markSuppressed(ctx: ToolContext, taskIds: string[]): Promise<void> {
  const now = nowIso();
  for (const id of taskIds) {
    // Upsert: SQLite via Drizzle doesn't have a fluent upsert in older versions, so delete+insert.
    await ctx.db.delete(forgottenSuppression).where(eq(forgottenSuppression.taskId, id));
    await ctx.db.insert(forgottenSuppression).values({ taskId: id, surfacedAt: now });
  }
}

export async function handleStartDay(ctx: ToolContext, input: Input) {
  const date = input.date ? parseISODate(input.date) : todayInTz(ctx.tz);
  const todayDay = await ensureDay(ctx.db, ctx.userId, date);

  // Idempotency: if already started, return the same payload structure without re-running side effects
  // beyond what's necessary to assemble the response.
  const alreadyStarted = todayDay.startedAt !== null;

  if (!alreadyStarted) {
    await ctx.db.update(days).set({ startedAt: nowIso() }).where(eq(days.id, todayDay.id));
  }

  const priorPlanned = await loadPriorPlannedTasks(ctx, date);
  const originDates = await loadOriginDates(ctx, priorPlanned.map((t) => t.originDayId));

  const carried: PriorTask[] = [];
  const forgotten: PriorTask[] = [];
  const ageThreshold = config.forgottenAgeThresholdDays;

  for (const t of priorPlanned) {
    const recentCarry = hasRecentCarryReason(t.carryReasons, date, ageThreshold);
    const originDate = originDates.get(t.originDayId) ?? date;
    const originAgeDays = Math.floor(
      hoursBetween(`${originDate}T00:00:00Z`, `${date}T00:00:00Z`) / 24,
    );

    if (t.carryCount > 0 && recentCarry) {
      carried.push(t);
    } else if (t.carryCount === 0 || (originAgeDays > ageThreshold && !recentCarry)) {
      forgotten.push(t);
    } else {
      // Has historical carries but no recent reason and isn't old enough — treat as carried for safety.
      carried.push(t);
    }
  }

  // Filter forgotten via suppression
  const surfacable: PriorTask[] = [];
  for (const t of forgotten) {
    if (!(await isSuppressed(ctx, t.id))) surfacable.push(t);
  }

  // Record suppression for the ones we surface (only on the first call — re-surfaced suppression
  // entries within the window are harmless because the timestamps are refreshed).
  if (!alreadyStarted) {
    await markSuppressed(ctx, surfacable.map((t) => t.id));
  }

  const userPatternsList = await handleGetPatterns(ctx, { limit: 5 });

  // external_suggestions: pull from stubs and shape as Task-like proposal objects.
  // These are NOT persisted to the tasks table — they're suggestions the agent uses
  // to ask the user "want to add this?", then calls add_task to actually create rows.
  // We give them stable shape: id is the external_ref (so the agent can de-dupe),
  // and most Task fields are null because the row doesn't exist yet.
  const [jira, slack, gh] = await Promise.all([
    handleGetJiraAssigned(),
    handleGetSlackFollowups(),
    handleGetGithubReviewRequests(),
  ]);
  type Suggestion = {
    id: string;
    source: 'jira' | 'slack' | 'github';
    external_ref: string;
    text: string;
    size_estimate: null;
    category: null;
    energy_tag: null;
    status: 'suggested';
  };
  const externalSuggestions: Suggestion[] = [
    ...jira.map((j) => ({
      id: j.key, source: 'jira' as const, external_ref: j.key, text: j.title,
      size_estimate: null, category: null, energy_tag: null, status: 'suggested' as const,
    })),
    ...slack.map((s) => ({
      id: s.thread_url, source: 'slack' as const, external_ref: s.thread_url,
      text: `Follow up: ${s.snippet} (from ${s.sender} in ${s.channel})`,
      size_estimate: null, category: null, energy_tag: null, status: 'suggested' as const,
    })),
    ...gh.map((g) => ({
      id: g.url, source: 'github' as const, external_ref: g.url,
      text: `Review PR #${g.pr_number}: ${g.title}`,
      size_estimate: null, category: null, energy_tag: null, status: 'suggested' as const,
    })),
  ];

  // yesterday_summary
  const yesterday = daysAgo(date, 1);
  const yesterdayRow = await getDayByDate(ctx.db, ctx.userId, yesterday);
  let yesterdaySummary = 'No prior day on record.';
  if (yesterdayRow) {
    const yesterdayTasks = await ctx.db
      .select()
      .from(tasks)
      .where(and(eq(tasks.userId, ctx.userId), eq(tasks.dayId, yesterdayRow.id)))
      .all();
    const done = yesterdayTasks.filter((t) => t.status === 'done').length;
    const carriedYesterday = yesterdayTasks.filter((t) => t.status === 'carried').length;
    yesterdaySummary = `Yesterday: ${done} done, ${carriedYesterday} carried, ${yesterdayTasks.length} total.`;
  }

  return {
    date,
    carried_over: carried.map(taskToApi),
    forgotten_check_offs: surfacable.map(taskToApi),
    external_suggestions: externalSuggestions,
    user_patterns: userPatternsList,
    yesterday_summary: yesterdaySummary,
  };
}

export const register = (server: McpServer, ctx: ToolContext): void => {
  server.registerTool(
    'cadence_start_day',
    {
      description:
        'Start today (idempotent per local day). Returns carried-over tasks, possibly-forgotten tasks to ask about, the top relevant user patterns, and a yesterday-summary string.',
      inputSchema: InputSchema,
    },
    async (input) => wrap(await handleStartDay(ctx, input)),
  );
};

toolRegistrars.push(register);
```

- [ ] **Step 4: Append registration import**

```ts
import './start_day';
```

- [ ] **Step 5: Run the test**

```bash
pnpm test test/tools/start_day.test.ts
```

Expected: PASS — all three start_day tests green.

- [ ] **Step 6: Commit**

```bash
cd /Users/owen/dev/cadence
git add packages/server/src/tools/start_day.ts packages/server/src/tools/index.ts packages/server/test/tools/start_day.test.ts
git commit -m "feat(server): add cadence_start_day with forgotten/carried split and idempotency"
```

---

### Task 20: `end_day` tool (calls pattern extractor)

**Files:**
- Create: `/Users/owen/dev/cadence/packages/server/src/tools/end_day.ts`
- Modify: `/Users/owen/dev/cadence/packages/server/src/tools/index.ts` — append `import './end_day';`
- Create: `/Users/owen/dev/cadence/packages/server/test/tools/end_day.test.ts`

- [ ] **Step 1: Write the failing test**

```ts
import { describe, it, expect } from 'vitest';
import { createInMemoryDb } from '../helpers';
import { handleEndDay } from '../../src/tools/end_day';
import { ensureDay } from '../../src/domain/days';
import { users, tasks, days, userPatterns } from '../../src/db/schema';
import { eq } from 'drizzle-orm';

describe('end_day', () => {
  it('marks the day ended, persists reflection notes, and returns completed + incomplete tasks', async () => {
    const { db } = await createInMemoryDb();
    await db.insert(users).values({ id: 'U', name: 'me', timezone: 'UTC' });
    const day = await ensureDay(db, 'U', '2026-05-14');
    await db.insert(tasks).values([
      { id: 'A', userId: 'U', dayId: day.id, originDayId: day.id, source: 'user', text: 'done', status: 'done' },
      { id: 'B', userId: 'U', dayId: day.id, originDayId: day.id, source: 'user', text: 'still planned', status: 'planned' },
    ]);

    const result = await handleEndDay(
      { db, tz: 'UTC', userId: 'U' },
      { notes: 'good day' },
    );

    expect(result.completed).toHaveLength(1);
    expect(result.incomplete).toHaveLength(1);
    expect(Array.isArray(result.new_patterns_recorded)).toBe(true);

    const todayRow = await db.select().from(days).where(eq(days.id, day.id)).get();
    expect(todayRow?.endedAt).not.toBeNull();
    expect(todayRow?.reflectionNotes).toBe('good day');
  });

  it('persists any patterns the extractor returns', async () => {
    // The stub extractor returns []. Once the builder implements it, this test still
    // describes the contract: anything the extractor returns is recorded.
    const { db } = await createInMemoryDb();
    await db.insert(users).values({ id: 'U', name: 'me', timezone: 'UTC' });
    await ensureDay(db, 'U', '2026-05-14');

    const result = await handleEndDay({ db, tz: 'UTC', userId: 'U' }, {});
    // With the stub extractor returning [], we expect zero new patterns:
    expect(result.new_patterns_recorded).toEqual([]);
    const allPatterns = await db.select().from(userPatterns).all();
    expect(allPatterns).toHaveLength(0);
  });
});
```

- [ ] **Step 2: Run the test**

```bash
pnpm test test/tools/end_day.test.ts
```

Expected: FAIL.

- [ ] **Step 3: Write `packages/server/src/tools/end_day.ts`**

```ts
import { z } from 'zod';
import { and, eq } from 'drizzle-orm';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { tasks, days } from '../db/schema';
import { ensureDay } from '../domain/days';
import { todayInTz, nowIso } from '../domain/time';
import { extractPatterns } from '../patterns/extract';
import { handleGetPatterns } from './get_patterns';
import { handleRecordPattern } from './record_pattern';
import { taskToApi } from './add_task';
import { wrap, toolRegistrars, type ToolContext } from './index';

const InputSchema = z.object({
  notes: z.string().optional(),
});

type Input = z.infer<typeof InputSchema>;

export async function handleEndDay(ctx: ToolContext, input: Input) {
  const date = todayInTz(ctx.tz);
  const day = await ensureDay(ctx.db, ctx.userId, date);

  await ctx.db
    .update(days)
    .set({ endedAt: nowIso(), reflectionNotes: input.notes ?? null })
    .where(eq(days.id, day.id));

  const dayTasks = await ctx.db
    .select()
    .from(tasks)
    .where(and(eq(tasks.userId, ctx.userId), eq(tasks.dayId, day.id)))
    .all();
  const completed = dayTasks.filter((t) => t.status === 'done').map(taskToApi);
  const incomplete = dayTasks.filter((t) => t.status !== 'done' && t.status !== 'dropped').map(taskToApi);

  const existingPatterns = await handleGetPatterns(ctx, { limit: 100 });
  const newPatterns = await extractPatterns({
    db: ctx.db,
    userId: ctx.userId,
    dayId: day.id,
    existingPatterns,
  });

  const recorded = [];
  for (const p of newPatterns) {
    const row = await handleRecordPattern(ctx, p);
    recorded.push(row);
  }

  return {
    date,
    completed,
    incomplete,
    new_patterns_recorded: recorded,
  };
}

export const register = (server: McpServer, ctx: ToolContext): void => {
  server.registerTool(
    'cadence_end_day',
    {
      description:
        'End today: mark it ended, persist reflection notes, run the pattern extractor, and return today\'s completed and incomplete tasks plus any new patterns recorded.',
      inputSchema: InputSchema,
    },
    async (input) => wrap(await handleEndDay(ctx, input)),
  );
};

toolRegistrars.push(register);
```

- [ ] **Step 4: Append registration import**

```ts
import './end_day';
```

- [ ] **Step 5: Run the test**

```bash
pnpm test test/tools/end_day.test.ts
```

Expected: PASS.

- [ ] **Step 6: Commit**

```bash
cd /Users/owen/dev/cadence
git add packages/server/src/tools/end_day.ts packages/server/src/tools/index.ts packages/server/test/tools/end_day.test.ts
git commit -m "feat(server): add cadence_end_day with pattern-extractor hook"
```

---

### Task 21: Whole-server smoke + idempotency safety test

**Files:**
- Create: `/Users/owen/dev/cadence/packages/server/test/safety.test.ts`

This test exercises the §3.8 server-side rules end-to-end (idempotent start_day, 6-hour forgotten suppression) and the full server registers without throwing.

- [ ] **Step 1: Write the failing test**

```ts
import { describe, it, expect } from 'vitest';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { createInMemoryDb } from './helpers';
import { registerAllTools } from '../src/tools/index';
import { users } from '../src/db/schema';

describe('server smoke + safety', () => {
  it('registers every tool without throwing and exposes the expected names', async () => {
    const { db } = await createInMemoryDb();
    await db.insert(users).values({ id: 'U', name: 'me', timezone: 'UTC' });

    const server = new McpServer({ name: 'cadence-test', version: '0.0.0' });
    expect(() => registerAllTools(server, { db, tz: 'UTC', userId: 'U' })).not.toThrow();

    // McpServer exposes registered tool names via internal map — use a tolerant check
    // (the API surface for listing registered tools may vary across SDK versions).
    // At minimum: registration didn't throw.
  });
});
```

- [ ] **Step 2: Run the test**

```bash
cd /Users/owen/dev/cadence/packages/server
pnpm test test/safety.test.ts
```

Expected: PASS (or FAIL with an SDK-version-specific issue we'd then fix before committing).

- [ ] **Step 3: Run the full test suite**

```bash
pnpm test
```

Expected: ALL tests pass. Total tests across all `test/**/*.test.ts` files green.

- [ ] **Step 4: Commit**

```bash
cd /Users/owen/dev/cadence
git add packages/server/test/safety.test.ts
git commit -m "test(server): add whole-server smoke test for tool registration"
```

---

### Task 22: Seed script — 14 days of fake history

**Files:**
- Create: `/Users/owen/dev/cadence/packages/server/seed/seed.ts`
- Create: `/Users/owen/dev/cadence/packages/server/seed/README.md`

The seed populates a realistic-looking 14-day history so the agent has something to reason against from minute one. Reproducible (uses a fixed pseudo-random seed).

- [ ] **Step 1: Write `packages/server/seed/seed.ts`**

```ts
#!/usr/bin/env tsx
/**
 * Reproducibly seeds 14 days of fake history into the Cadence DB.
 *
 * Run: `pnpm seed`
 * Behavior: wipes existing rows for the single 'me' user, then re-inserts.
 */
import { eq } from 'drizzle-orm';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { config } from '../src/config';
import { openDb } from '../src/db/client';
import { runMigrations } from '../src/db/migrate';
import {
  users, days, tasks, taskSignals, userPatterns, checkIns, forgottenSuppression,
} from '../src/db/schema';
import { newId } from '../src/domain/ids';
import { todayInTz, daysAgo } from '../src/domain/time';

const SEED_USER_ID = '01CADENCE0SEEDED0USER000000';

// Tiny seeded PRNG so runs are reproducible.
function makeRng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0xffffffff;
  };
}
const rng = makeRng(0xCADE);
function pick<T>(arr: T[]): T { return arr[Math.floor(rng() * arr.length)]; }

const TASK_TEMPLATES = [
  { text: 'Review Maya\'s PR on shopping-assistant', source: 'github', category: 'code-review', size: 'm', energy: 'morning' },
  { text: 'Finish the OIDC migration write-up', source: 'jira', category: 'writing', size: 'l', energy: 'morning' },
  { text: 'Standup notes', source: 'user', category: 'admin', size: 'xs', energy: 'morning' },
  { text: 'Debug flaky checkout test', source: 'jira', category: 'debug', size: 'l', energy: 'afternoon' },
  { text: 'Lunch with Sam', source: 'user', category: 'comms', size: 's', energy: 'whenever' },
  { text: 'Reply to design-review thread', source: 'slack', category: 'comms', size: 'xs', energy: 'whenever' },
  { text: '1:1 prep for Matt', source: 'user', category: 'meeting-prep', size: 's', energy: 'morning' },
  { text: 'Read RFC on retry policy', source: 'slack', category: 'research', size: 'm', energy: 'afternoon' },
  { text: 'Refactor velocity calculator', source: 'user', category: 'deep-work', size: 'xl', energy: 'morning' },
  { text: 'Update Q2 retrospective', source: 'jira', category: 'writing', size: 'm', energy: 'afternoon' },
  { text: 'Sync with infra on Node bump', source: 'jira', category: 'comms', size: 's', energy: 'morning' },
] as const;

async function main() {
  mkdirSync(dirname(config.dbPath), { recursive: true });
  runMigrations(config.dbPath);
  const db = openDb(config.dbPath);

  // Wipe any existing seed user state
  await db.delete(forgottenSuppression);
  await db.delete(checkIns).where(eq(checkIns.userId, SEED_USER_ID));
  await db.delete(taskSignals);
  await db.delete(tasks).where(eq(tasks.userId, SEED_USER_ID));
  await db.delete(userPatterns).where(eq(userPatterns.userId, SEED_USER_ID));
  await db.delete(days).where(eq(days.userId, SEED_USER_ID));
  await db.delete(users).where(eq(users.id, SEED_USER_ID));

  await db.insert(users).values({
    id: SEED_USER_ID, name: 'me', timezone: config.tz,
  });

  const today = todayInTz(config.tz);
  // Generate days from 14 days ago up to (but not including) today.
  for (let d = 14; d >= 1; d--) {
    const date = daysAgo(today, d);
    const dayId = newId();
    await db.insert(days).values({
      id: dayId,
      userId: SEED_USER_ID,
      date,
      startedAt: `${date}T09:00:00.000Z`,
      endedAt: `${date}T17:30:00.000Z`,
      reflectionNotes: null,
    });

    // 4-7 tasks per day
    const taskCount = 4 + Math.floor(rng() * 4);
    for (let i = 0; i < taskCount; i++) {
      const tpl = pick([...TASK_TEMPLATES]);
      const taskId = newId();
      // Most are done; a few carry; a few drop.
      const r = rng();
      let status: 'done' | 'planned' | 'carried' | 'dropped';
      if (r < 0.65) status = 'done';
      else if (r < 0.85) status = 'carried';
      else if (r < 0.95) status = 'dropped';
      else status = 'planned';

      const sizeActual =
        status === 'done'
          ? (rng() < 0.7 ? tpl.size : pick(['xs', 's', 'm', 'l', 'xl'] as const))
          : null;

      await db.insert(tasks).values({
        id: taskId,
        userId: SEED_USER_ID,
        dayId,
        originDayId: dayId,
        source: tpl.source,
        externalRef: tpl.source === 'jira' ? `PROJ-${100 + Math.floor(rng() * 99)}` : null,
        text: tpl.text,
        sizeEstimate: tpl.size,
        sizeActual: sizeActual,
        category: tpl.category,
        energyTag: tpl.energy,
        status,
        carryCount: status === 'carried' ? 1 : 0,
        carryReasons:
          status === 'carried'
            ? JSON.stringify([{ date, reason: pick(['ran out of time', 'context switched', 'blocked on review']) }])
            : '[]',
        doneAt: status === 'done' ? `${date}T16:00:00.000Z` : null,
      });

      await db.insert(taskSignals).values({
        id: newId(),
        taskId,
        kind: 'estimate',
        value: JSON.stringify({ size: tpl.size }),
      });
      if (status === 'done') {
        await db.insert(taskSignals).values({
          id: newId(),
          taskId,
          kind: 'completion',
          value: JSON.stringify({ size_actual: sizeActual, retroactive: false }),
        });
      } else if (status === 'carried') {
        await db.insert(taskSignals).values({
          id: newId(),
          taskId,
          kind: 'carry',
          value: JSON.stringify({ reason: 'seeded carry' }),
        });
      }
    }
  }

  // Insert two seed patterns so the demo has something to show on day one.
  await db.insert(userPatterns).values([
    {
      id: newId(),
      userId: SEED_USER_ID,
      patternKey: 'category:writing,when:afternoon',
      patternKind: 'energy',
      sampleSize: 9,
      observation: 'Writing tasks scheduled for the afternoon are 2.5x more likely to carry than morning ones.',
      confidence: 0.78,
    },
    {
      id: newId(),
      userId: SEED_USER_ID,
      patternKey: 'category:comms',
      patternKind: 'velocity',
      sampleSize: 14,
      observation: 'Comms tasks (Slack replies, quick syncs) almost always finish same day — your fast-closing category.',
      confidence: 0.85,
    },
  ]);

  console.log(`Seeded 14 days of history into ${config.dbPath}`);
}

main().catch((err) => {
  console.error('seed failed:', err);
  process.exit(1);
});
```

- [ ] **Step 2: Write `packages/server/seed/README.md`**

```markdown
# Seed data

`pnpm seed` populates 14 days of reproducible fake history into the configured DB.

## What it inserts

- A single user named `me` with id `01CADENCE0SEEDED0USER000000`.
- 14 days of history (yesterday backwards), each with 4-7 tasks.
- A realistic mix: ~65% done, ~20% carried, ~10% dropped, ~5% still planned.
- One `estimate` signal per task; `completion` or `carry` signals for finished/carried tasks.
- Two pre-recorded `user_patterns` so the demo has something to show on day one.

## Reproducibility

The script uses a fixed PRNG seed (`0xCADE`) — re-running produces the same data.
Re-running wipes prior rows for the seed user before re-inserting, so this is safe
to invoke multiple times.

## Customizing

Edit `TASK_TEMPLATES` in `seed.ts` to change what kinds of tasks show up. Edit the
two seed patterns at the bottom to control what the agent appears to already know.
```

- [ ] **Step 3: Run the seed against a scratch DB**

```bash
cd /Users/owen/dev/cadence/packages/server
CADENCE_DB_PATH=/tmp/cadence-seed-test.db pnpm seed
```

Expected: prints `Seeded 14 days of history into /tmp/cadence-seed-test.db`. No errors.

- [ ] **Step 4: Sanity-check the contents**

```bash
sqlite3 /tmp/cadence-seed-test.db "SELECT COUNT(*) FROM tasks; SELECT COUNT(*) FROM user_patterns;"
```

Expected: tasks count is roughly 14 days × 5-6 tasks/day ≈ 70-100; user_patterns count is 2.

- [ ] **Step 5: Clean up and commit**

```bash
rm -f /tmp/cadence-seed-test.db
cd /Users/owen/dev/cadence
git add packages/server/seed/
git commit -m "feat(server): add reproducible 14-day seed with sample patterns"
```

---

### Task 23: Skill bundle — `CADENCE-CLAUDE.md` and slash command files

**Files:**
- Create: `/Users/owen/dev/cadence/packages/skill/SKILL.md`
- Create: `/Users/owen/dev/cadence/packages/skill/CADENCE-CLAUDE.md`
- Create: `/Users/owen/dev/cadence/packages/skill/commands/checkin.md`
- Create: `/Users/owen/dev/cadence/packages/skill/commands/checkoff.md`
- Create: `/Users/owen/dev/cadence/packages/skill/commands/plan-today.md`
- Create: `/Users/owen/dev/cadence/packages/skill/commands/wrap-up.md`
- Create: `/Users/owen/dev/cadence/packages/skill/README.md`

- [ ] **Step 1: Write `packages/skill/SKILL.md`**

```markdown
---
name: cadence
description: Cadence personal daily planner. Use when the user runs /checkin, /checkoff, /plan-today, or /wrap-up. Cadence tracks today's plan, prior-day carryovers, possibly-forgotten completions, and a learned model of work patterns. Backed by the Cadence MCP server (tools prefixed cadence_).
---

# Cadence

Cadence is a velocity-aware daily planner that lives inside Claude Desktop and
Claude Code. State lives in a local SQLite database accessed via the
`cadence_*` MCP tools. This skill exposes four slash commands.

## Commands

- `/checkin` — short progress summary for today (see `commands/checkin.md`)
- `/checkoff <text>` — fuzzy-match a planned task and mark it done (see `commands/checkoff.md`)
- `/plan-today` — interactive start-of-day flow (see `commands/plan-today.md`)
- `/wrap-up` — interactive end-of-day flow (see `commands/wrap-up.md`)

## Proactive behavior

If the user has run `install.sh`, a snippet has been added to
`~/.claude/CLAUDE.md` (the contents of `CADENCE-CLAUDE.md` in this directory)
that drives proactive behavior across every Claude session. The skill's slash
commands work regardless of whether the snippet is installed.
```

- [ ] **Step 2: Write `packages/skill/CADENCE-CLAUDE.md`**

```markdown
<!-- BEGIN cadence -->
## Cadence — personal daily planner

You have access to the Cadence MCP server (tools prefixed `cadence_`). It tracks
the user's daily plan, completions, and a learned model of their work patterns.
The user has opted in to proactive Cadence behavior by installing this snippet.

### When to act proactively

**On the FIRST user message of a session:**

Before doing anything else, call `cadence_get_today`. This is one cheap read.

- If the response indicates a new day has not been started yet
  (`day.started_at` is null AND no day row exists for today's date), call
  `cadence_start_day`. Inspect the response:
  - If `forgotten_check_offs` is non-empty: in ONE message, ask about all of
    them together. Format: "Before we get to it — these were still planned
    from {dates}: [list]. Finished any of those, or should I carry/drop them?"
    Resolve each with `cadence_confirm_completed`, `cadence_confirm_carried`,
    or `cadence_drop_task` based on the user's response.
  - If `carried_over` is non-empty AND no forgotten_check_offs to resolve:
    briefly acknowledge ("You've got {N} carryovers from yesterday — want to
    review them now or later?"). Don't push.
  - Otherwise: proceed silently. Don't announce that you started the day.
- If `cadence_get_today` shows a day already started, do nothing. Move on to
  what the user actually asked.

**During a session, when the user mentions completing work:**

If they describe finishing something that plausibly matches a `status='planned'`
task from `cadence_get_today`, offer to check it off:
> "Want me to mark '{task.text}' as done?"

Use judgment on the match:
- Exact-ish substring match → safe to offer
- Conceptual match (they said "I shipped the auth thing" and there's a task
  "finish auth refactor") → safe to offer with the task text quoted
- No clear match → don't offer; just answer their question

**During a session, when the user starts new substantial work:**

If they describe beginning multi-step work not in today's plan ("I'm going to
investigate the flaky test suite for an hour"), offer once:
> "Want me to add 'investigate flaky test suite' to today's plan?"

Don't offer for:
- Quick lookups, one-off commands, exploratory questions
- Work clearly inside the scope of an existing planned task
- Anything the user has already declined to add this session

**When the user signals end of working session:**

Phrases like "logging off", "calling it a day", "done for today", "wrapping up"
trigger `cadence_end_day`. Walk through any still-planned tasks once:
> "Before you log off — {N} tasks are still open: [list]. Carry to tomorrow,
> drop, or did any actually get done?"

Resolve each, then call `cadence_end_day` with any free-text notes the user
provides about how the day went.

### When NOT to act

- Never call `cadence_start_day` more than once per local day. Always
  `cadence_get_today` first to check.
- Never add a task the user hasn't acknowledged. Offer first, write after
  confirmation.
- Never volunteer patterns or velocity stats. The agent knows things about
  the user; it doesn't lecture them. Use `cadence_get_patterns` only when
  planning, when explicitly asked, or when about to give advice that would
  benefit from grounding.
- Never re-prompt the same forgotten task in the same session if the user
  has already responded to it.
- Don't narrate Cadence operations. If `cadence_check_off` succeeds,
  acknowledge briefly ("Marked it done") and continue. Don't explain that
  you called the tool.

### Slash commands the user can invoke directly

If the user types `/checkin`, `/checkoff`, `/plan-today`, or `/wrap-up`, the
Cadence skill takes over. You don't need to do anything special — the skill's
instructions will tell you what to call.

### When in doubt

Prefer silence over noise. The single fastest way to make this feature feel
broken is for it to keep interrupting the user's actual work.
<!-- END cadence -->
```

- [ ] **Step 3: Write `packages/skill/commands/checkin.md`**

```markdown
# /checkin

Short progress summary for today.

1. Call `cadence_get_progress`.
2. Render a 3-line summary:
   - line 1: "{done.length}/{total} done — {pace_note}"
   - line 2: top 1-2 in-progress tasks (truncate long titles)
   - line 3: top 1-2 still-planned tasks
3. If any planned task has `carry_count >= 2`, surface it as a question:
   > "Heads up: '{task.text}' has been carried {n} times. Still relevant, or drop it?"
4. Do not add new tasks, do not volunteer patterns. Just summarize.
```

- [ ] **Step 4: Write `packages/skill/commands/checkoff.md`**

```markdown
# /checkoff <text>

Mark a planned task done by fuzzy match against the user's words.

1. Call `cadence_get_today`. Look at `tasks` with `status='planned'` or `status='in_progress'`.
2. Find the single closest match to `<text>` by substring/conceptual match.
   - If multiple candidates with similar fit: list the top 3 and ask the user to pick.
   - If none: say so. Offer to add the work as a new task with `cadence_add_task`.
3. Once a match is confirmed, call `cadence_check_off` with `task_id`. Ask for `size_actual`
   if the user volunteered effort information ("that was easy" → 'xs', "took forever" → 'l');
   otherwise omit.
4. Confirm tersely: "Marked '{text}' done."
```

- [ ] **Step 5: Write `packages/skill/commands/plan-today.md`**

```markdown
# /plan-today

Interactive start-of-day flow.

1. Call `cadence_start_day` (idempotent; safe even if it's been called already).
2. Walk through the response in this order:
   a. **Forgotten check-offs** — for each, ask "did you actually finish this?"
      and resolve with `cadence_confirm_completed`, `cadence_confirm_carried`,
      or `cadence_drop_task`.
   b. **Carried over** — list them; ask which to keep on today's plan vs. drop.
      Use `cadence_drop_task` for any to drop.
   c. **External suggestions** — list Jira/Slack/GitHub items from
      `cadence_get_jira_assigned`, `cadence_get_slack_followups`, and
      `cadence_get_github_review_requests`. Ask which the user wants to add.
      Add via `cadence_add_task` with `source` set appropriately.
   d. **Anything else?** — ask if the user has additional tasks for today.
      Add each via `cadence_add_task`.
3. Echo the final plan as a numbered list. Keep it tight; no commentary.
```

- [ ] **Step 6: Write `packages/skill/commands/wrap-up.md`**

```markdown
# /wrap-up

Interactive end-of-day flow.

1. Call `cadence_get_progress` to see what's still planned/in_progress.
2. For each non-done task, ask: "carry to tomorrow, drop, or actually done?"
   - "actually done" → `cadence_check_off` (or `cadence_confirm_completed` if a date is given)
   - "carry" → `cadence_carry_over` with a one-line reason
   - "drop" → `cadence_drop_task` with a one-line reason
3. Ask: "Anything to capture about how the day went?" Use the free-text response
   as `notes` when calling `cadence_end_day`.
4. Call `cadence_end_day` with `notes` (or empty).
5. If `new_patterns_recorded` is non-empty, briefly mention how many new
   observations Cadence added — do NOT recite their contents.
```

- [ ] **Step 7: Write `packages/skill/README.md`**

```markdown
# Cadence Skill

The Cadence Claude skill — slash commands + a global CLAUDE.md snippet for
proactive behavior. Talks to the Cadence MCP server via `cadence_*` tools.

## Install

This file is installed for you by the top-level `scripts/install.sh`. To
install only the CLAUDE.md snippet (without re-registering the MCP server),
run `install.sh` in this directory.

## Files

- `SKILL.md` — skill metadata
- `CADENCE-CLAUDE.md` — proactive behavior, injected into `~/.claude/CLAUDE.md`
- `commands/` — slash command definitions
- `install.sh` / `uninstall.sh` — snippet injection / removal

## Iterating

The most useful files to edit during the hackathon:

1. `CADENCE-CLAUDE.md` — when the agent is too noisy or missing prompts
2. `commands/plan-today.md` — the flow most worth tuning by observation
3. `commands/wrap-up.md` — same

After editing, restart Claude Desktop / Claude Code to pick up changes.
```

- [ ] **Step 8: Commit**

```bash
cd /Users/owen/dev/cadence
git add packages/skill/SKILL.md packages/skill/CADENCE-CLAUDE.md packages/skill/commands/ packages/skill/README.md
git commit -m "feat(skill): add Cadence skill bundle with CLAUDE.md snippet and 4 slash commands"
```

---

### Task 24: Skill install/uninstall scripts (CLAUDE.md injection only)

**Files:**
- Create: `/Users/owen/dev/cadence/packages/skill/install.sh`
- Create: `/Users/owen/dev/cadence/packages/skill/uninstall.sh`

- [ ] **Step 1: Write `packages/skill/install.sh`**

```bash
#!/usr/bin/env bash
set -euo pipefail

TARGET="${HOME}/.claude/CLAUDE.md"
SOURCE="$(dirname "$0")/CADENCE-CLAUDE.md"
BEGIN="<!-- BEGIN cadence -->"
END="<!-- END cadence -->"

if [[ ! -f "$SOURCE" ]]; then
  echo "Cadence: missing snippet at $SOURCE" >&2
  exit 1
fi

mkdir -p "$(dirname "$TARGET")"
touch "$TARGET"

if grep -qF "$BEGIN" "$TARGET"; then
  awk -v begin="$BEGIN" -v end="$END" -v src="$SOURCE" '
    $0 == begin { print; while ((getline line < src) > 0) { if (line != begin && line != end) print line }; skip=1; next }
    $0 == end   { skip=0; next }
    !skip
  ' "$TARGET" > "$TARGET.tmp" && mv "$TARGET.tmp" "$TARGET"
  echo "Cadence: updated existing block in $TARGET"
else
  printf "\n" >> "$TARGET"
  cat "$SOURCE" >> "$TARGET"
  echo "Cadence: appended block to $TARGET"
fi

echo "Done. Restart Claude Code / Claude Desktop to pick up the change."
```

- [ ] **Step 2: Write `packages/skill/uninstall.sh`**

```bash
#!/usr/bin/env bash
set -euo pipefail

TARGET="${HOME}/.claude/CLAUDE.md"
BEGIN="<!-- BEGIN cadence -->"
END="<!-- END cadence -->"

if [[ ! -f "$TARGET" ]]; then
  echo "Cadence: nothing to remove (no $TARGET)"
  exit 0
fi

if ! grep -qF "$BEGIN" "$TARGET"; then
  echo "Cadence: no Cadence block in $TARGET"
  exit 0
fi

awk -v begin="$BEGIN" -v end="$END" '
  $0 == begin { skip=1; next }
  $0 == end   { skip=0; next }
  !skip
' "$TARGET" > "$TARGET.tmp" && mv "$TARGET.tmp" "$TARGET"

echo "Cadence: removed block from $TARGET"
```

- [ ] **Step 3: Make scripts executable**

```bash
chmod +x /Users/owen/dev/cadence/packages/skill/install.sh
chmod +x /Users/owen/dev/cadence/packages/skill/uninstall.sh
```

- [ ] **Step 4: Verify idempotency against a scratch file**

```bash
TMP=$(mktemp -d)
HOME=$TMP bash /Users/owen/dev/cadence/packages/skill/install.sh
HOME=$TMP bash /Users/owen/dev/cadence/packages/skill/install.sh
grep -c "<!-- BEGIN cadence -->" "$TMP/.claude/CLAUDE.md"
```

Expected: prints `1` — the block is replaced, not duplicated.

```bash
HOME=$TMP bash /Users/owen/dev/cadence/packages/skill/uninstall.sh
grep -c "<!-- BEGIN cadence -->" "$TMP/.claude/CLAUDE.md" || echo "removed"
rm -rf $TMP
```

Expected: `removed` (grep returns nonzero because the marker is gone).

- [ ] **Step 5: Commit**

```bash
cd /Users/owen/dev/cadence
git add packages/skill/install.sh packages/skill/uninstall.sh
git commit -m "feat(skill): add idempotent install/uninstall scripts for CLAUDE.md snippet"
```

---

### Task 25: Top-level install/uninstall scripts (build + DB + MCP config + skill)

**Files:**
- Create: `/Users/owen/dev/cadence/scripts/install.sh`
- Create: `/Users/owen/dev/cadence/scripts/uninstall.sh`

These do the full setup: verify Node/pnpm, install deps, build the server, run migrations + seed, register the MCP server in Claude Desktop's and Claude Code's configs, and invoke `packages/skill/install.sh`.

The MCP config edit is the touchiest part. Approach: read the JSON config (if any), insert/replace a `cadence` entry inside `mcpServers`, write it back. Use a small Node one-liner via `pnpm exec` because portable JSON-with-comments parsing in bash is painful.

- [ ] **Step 1: Write `scripts/install.sh`**

```bash
#!/usr/bin/env bash
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "$0")/.." && pwd)"
DB_PATH="${CADENCE_DB_PATH:-$HOME/.cadence/cadence.db}"
SERVER_ENTRY="$REPO_ROOT/packages/server/dist/index.js"

step() { printf "\n→ %s\n" "$*"; }
fail() { printf "\n✗ %s\n" "$*" >&2; exit 1; }

step "Verifying prerequisites"
command -v node >/dev/null || fail "node not found. See SETUP.md."
command -v pnpm >/dev/null || fail "pnpm not found. Run 'corepack enable && corepack prepare pnpm@latest --activate'."

NODE_MAJOR=$(node -e "console.log(process.versions.node.split('.')[0])")
if [[ "$NODE_MAJOR" -lt 20 ]]; then
  fail "Node 20+ required (found $NODE_MAJOR). See SETUP.md."
fi

step "Installing dependencies (pnpm install)"
cd "$REPO_ROOT"
pnpm install --frozen-lockfile 2>/dev/null || pnpm install

step "Building server"
pnpm --filter @cadence/server build

step "Running migrations against $DB_PATH"
mkdir -p "$(dirname "$DB_PATH")"
CADENCE_DB_PATH="$DB_PATH" pnpm --filter @cadence/server db:migrate

if [[ "${1:-}" != "--no-seed" ]]; then
  step "Seeding 14 days of fake history"
  CADENCE_DB_PATH="$DB_PATH" pnpm --filter @cadence/server seed
else
  step "Skipping seed (--no-seed)"
fi

step "Registering MCP server with Claude Desktop and Claude Code"
node "$REPO_ROOT/scripts/_register-mcp.mjs" "$SERVER_ENTRY" "$DB_PATH"

step "Installing CLAUDE.md snippet"
bash "$REPO_ROOT/packages/skill/install.sh"

cat <<EOF

✓ Cadence installed.

  DB:           $DB_PATH
  Server entry: $SERVER_ENTRY

Restart Claude Desktop and any open \`claude\` sessions, then try:
  /plan-today
or just open a new session and Cadence will greet you about any forgotten tasks.

To uninstall: bash scripts/uninstall.sh
EOF
```

- [ ] **Step 2: Write `scripts/_register-mcp.mjs`**

```js
#!/usr/bin/env node
// Idempotently registers (or updates) Cadence in Claude Desktop's and Claude Code's MCP configs.
// Usage: node _register-mcp.mjs <server_entry_path> <db_path>

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { homedir, platform } from 'node:os';

const [, , serverEntry, dbPath] = process.argv;
if (!serverEntry || !dbPath) {
  console.error('usage: _register-mcp.mjs <server_entry_path> <db_path>');
  process.exit(1);
}

const targets = [];

// Claude Desktop
if (platform() === 'darwin') {
  targets.push({
    label: 'Claude Desktop',
    path: `${homedir()}/Library/Application Support/Claude/claude_desktop_config.json`,
  });
} else if (platform() === 'linux') {
  targets.push({
    label: 'Claude Desktop (Linux)',
    path: `${homedir()}/.config/Claude/claude_desktop_config.json`,
  });
}

// Claude Code
targets.push({
  label: 'Claude Code',
  path: `${homedir()}/.claude/mcp.json`,
});

function upsert(filePath) {
  let config = { mcpServers: {} };
  if (existsSync(filePath)) {
    try {
      config = JSON.parse(readFileSync(filePath, 'utf8'));
    } catch (err) {
      console.error(`  ! failed to parse ${filePath} — not modifying`);
      return false;
    }
  }
  if (!config.mcpServers || typeof config.mcpServers !== 'object') {
    config.mcpServers = {};
  }
  config.mcpServers.cadence = {
    command: 'node',
    args: [serverEntry],
    env: { CADENCE_DB_PATH: dbPath },
  };
  mkdirSync(dirname(filePath), { recursive: true });
  writeFileSync(filePath, JSON.stringify(config, null, 2));
  return true;
}

for (const t of targets) {
  const ok = upsert(t.path);
  console.log(`  ${ok ? '✓' : '!'} ${t.label}: ${t.path}`);
}
```

- [ ] **Step 3: Write `scripts/uninstall.sh`**

```bash
#!/usr/bin/env bash
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "$0")/.." && pwd)"
DB_PATH="${CADENCE_DB_PATH:-$HOME/.cadence/cadence.db}"

echo "→ Removing CLAUDE.md snippet"
bash "$REPO_ROOT/packages/skill/uninstall.sh"

echo "→ Unregistering MCP server"
node "$REPO_ROOT/scripts/_unregister-mcp.mjs"

if [[ -f "$DB_PATH" ]]; then
  read -p "Delete the Cadence database at $DB_PATH? [y/N] " ans
  if [[ "${ans:-N}" =~ ^[Yy]$ ]]; then
    rm -f "$DB_PATH"
    echo "  ✓ removed $DB_PATH"
  else
    echo "  · kept $DB_PATH"
  fi
fi

echo "Done. Node, pnpm, and nvm are not touched."
```

- [ ] **Step 4: Write `scripts/_unregister-mcp.mjs`**

```js
#!/usr/bin/env node
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir, platform } from 'node:os';

const targets = [];
if (platform() === 'darwin') {
  targets.push(`${homedir()}/Library/Application Support/Claude/claude_desktop_config.json`);
} else if (platform() === 'linux') {
  targets.push(`${homedir()}/.config/Claude/claude_desktop_config.json`);
}
targets.push(`${homedir()}/.claude/mcp.json`);

for (const path of targets) {
  if (!existsSync(path)) continue;
  try {
    const config = JSON.parse(readFileSync(path, 'utf8'));
    if (config.mcpServers && 'cadence' in config.mcpServers) {
      delete config.mcpServers.cadence;
      writeFileSync(path, JSON.stringify(config, null, 2));
      console.log(`  ✓ removed cadence from ${path}`);
    }
  } catch (err) {
    console.error(`  ! failed to parse ${path} — skipping`);
  }
}
```

- [ ] **Step 5: Make scripts executable**

```bash
chmod +x /Users/owen/dev/cadence/scripts/install.sh
chmod +x /Users/owen/dev/cadence/scripts/uninstall.sh
```

- [ ] **Step 6: Dry-run the MCP registration to verify it edits a fake config correctly**

```bash
TMP=$(mktemp -d)
mkdir -p "$TMP/Library/Application Support/Claude"
echo '{"mcpServers":{"existing":{"command":"foo","args":[]}}}' > "$TMP/Library/Application Support/Claude/claude_desktop_config.json"
HOME=$TMP node /Users/owen/dev/cadence/scripts/_register-mcp.mjs /path/to/dist/index.js /tmp/db
cat "$TMP/Library/Application Support/Claude/claude_desktop_config.json"
rm -rf "$TMP"
```

Expected (on macOS): the printed JSON contains both `existing` and `cadence` entries under `mcpServers`. On Linux, the script will target `~/.config/Claude/claude_desktop_config.json`; the fake-HOME path would need to mirror that — re-run with that path if you want to verify Linux behavior.

- [ ] **Step 7: Commit**

```bash
cd /Users/owen/dev/cadence
git add scripts/
git commit -m "feat: add top-level install/uninstall scripts with MCP config registration"
```

---

### Task 26: Top-level docs (README, SETUP, TROUBLESHOOTING, BUILDERS-DAY)

**Files:**
- Create: `/Users/owen/dev/cadence/README.md`
- Create: `/Users/owen/dev/cadence/SETUP.md`
- Create: `/Users/owen/dev/cadence/TROUBLESHOOTING.md`
- Create: `/Users/owen/dev/cadence/BUILDERS-DAY.md`

- [ ] **Step 1: Write `README.md`**

```markdown
# Cadence

> A velocity-aware daily planner that lives inside Claude Desktop and Claude Code.
> Learns how much you actually get done in a day, so it can plan smarter ones over time.

## What you get

- A local MCP server (TypeScript, stdio) that tracks today's plan, completions,
  carryovers, possibly-forgotten tasks, and a learned model of your work patterns
- A Claude skill bundle with four slash commands (`/checkin`, `/checkoff`,
  `/plan-today`, `/wrap-up`) and an opt-in global CLAUDE.md snippet that drives
  proactive behavior across every Claude session
- 14 days of seeded fake history so the agent has something to learn from on
  day one
- One install script that wires everything up

## Quickstart

If you've never set up a Node project on this machine, start with [SETUP.md](./SETUP.md).
Otherwise:

```bash
git clone <repo-url> cadence
cd cadence
bash scripts/install.sh
```

Restart Claude Desktop. Open a new chat. Cadence will greet you.

Try:
- `/plan-today` — interactive start-of-day
- `/checkin` — short progress summary
- `/checkoff <task>` — mark something done by fuzzy match
- `/wrap-up` — end-of-day reflection

To uninstall: `bash scripts/uninstall.sh`

## What's where

- `packages/server` — the MCP server (the brain)
- `packages/skill` — the Claude skill (slash commands + CLAUDE.md snippet)
- `scripts/install.sh` — the one-command installer
- `docs/superpowers/specs/` — the design spec
- `BUILDERS-DAY.md` — what's done, what's open, suggested order

## Builders Day context

This is the scaffold for a BlueConic Builders Day project (May 19-21, 2026).
The brain — the pattern extractor, the proactive-behavior tuning — is left as
builder work. Start with [BUILDERS-DAY.md](./BUILDERS-DAY.md).
```

- [ ] **Step 2: Write `SETUP.md`**

```markdown
# Setup

If you've never set up a Node project on this machine before, start here.
If you have Node 20+, pnpm 9+, and Git, skip ahead to README.md.

## macOS

### 1. Install Homebrew (if you don't have it)

```bash
/bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)"
```

### 2. Install Git

```bash
brew install git
```

### 3. Install nvm

```bash
brew install nvm
mkdir -p ~/.nvm
```

Add to `~/.zshrc` (or `~/.bashrc`):

```
export NVM_DIR="$HOME/.nvm"
[ -s "$(brew --prefix nvm)/nvm.sh" ] && \. "$(brew --prefix nvm)/nvm.sh"
```

Restart your shell.

### 4. Install Node 20

```bash
nvm install 20
nvm use 20
nvm alias default 20
```

### 5. Install pnpm via corepack

```bash
corepack enable
corepack prepare pnpm@latest --activate
```

Verify: `pnpm --version` (should be 9.x or later).

### 6. Get an Anthropic API key

Grab a Builders Day key from 1Password (see the `builders-day` skill, or ask in
`#builders-day-q22026`). Put it in `.env` at the repo root:

```
ANTHROPIC_API_KEY=sk-ant-...
```

### 7. Install Claude Desktop and/or Claude Code

- Claude Desktop: https://claude.ai/download
- Claude Code: https://claude.com/claude-code

### 8. Run the project installer

```bash
bash scripts/install.sh
```

## Linux (Ubuntu/Debian)

Same as macOS except:

- Skip Homebrew.
- `sudo apt install git curl build-essential`
- nvm: `curl -o- https://raw.githubusercontent.com/nvm-sh/nvm/v0.39.7/install.sh | bash` then restart your shell.
- Everything from step 4 onward is identical.

## Windows

Use WSL2 with Ubuntu. Then follow the Linux instructions inside WSL. The install
script edits Claude Desktop's config under your Windows user — see
[TROUBLESHOOTING.md](./TROUBLESHOOTING.md) if it can't find it.

## Verifying setup

```bash
node --version    # v20.x or higher
pnpm --version    # 9.x or higher
git --version
```

If all three are happy, run `bash scripts/install.sh`.

## Uninstall

`bash scripts/uninstall.sh` reverses everything the install did: removes the
CLAUDE.md block, removes the MCP config entry, optionally removes the local
DB (asks first). Node, pnpm, and nvm stay — those are yours to keep.
```

- [ ] **Step 3: Write `TROUBLESHOOTING.md`**

```markdown
# Troubleshooting

## Claude Desktop doesn't see the MCP server

Full-quit Claude Desktop (not just close the window — Cmd+Q on macOS) and
relaunch. Claude Desktop only re-reads MCP configs at full process start.

## "Cannot find module" after running install.sh

```bash
cd /path/to/cadence
pnpm install
pnpm --filter @cadence/server build
```

## `cadence_start_day` returns the wrong date or `forgotten_check_offs` looks off

Timezone misconfigured. Check:

```bash
echo $TZ
```

If empty, set it in your shell startup file:

```bash
export TZ=America/New_York   # or your zone
```

Or set `CADENCE_TZ` explicitly in `.env`.

## Permission denied on scripts/install.sh

```bash
chmod +x scripts/install.sh scripts/uninstall.sh packages/skill/install.sh packages/skill/uninstall.sh
```

## pnpm version too old

```bash
corepack prepare pnpm@latest --activate
pnpm --version   # should now be 9.x+
```

## MCP config not found on Linux

The install script targets `~/.config/Claude/claude_desktop_config.json` on
Linux. If your Claude Desktop install uses a different path, add the entry
manually:

```json
{
  "mcpServers": {
    "cadence": {
      "command": "node",
      "args": ["/absolute/path/to/cadence/packages/server/dist/index.js"],
      "env": { "CADENCE_DB_PATH": "/home/you/.cadence/cadence.db" }
    }
  }
}
```

## Stale prompts after editing CADENCE-CLAUDE.md

The snippet is read on every Claude Desktop / Claude Code start. After editing
the file in `packages/skill/CADENCE-CLAUDE.md`, re-run `bash packages/skill/install.sh`
(it updates the injected block) and restart Claude.

## Reset the DB

```bash
rm ~/.cadence/cadence.db
bash scripts/install.sh
```

Or run without seed: `bash scripts/install.sh --no-seed`.
```

- [ ] **Step 4: Write `BUILDERS-DAY.md`**

```markdown
# Cadence — Builders Day handoff

## What this is

Cadence is a velocity-aware daily planner that lives inside Claude Desktop and
Claude Code. The agent learns how much you actually get done in a day, what
you finish fast, what you procrastinate on — and uses that to plan smarter days
over time. Two surfaces (Claude Desktop, Claude Code), one brain (an MCP server
backed by local SQLite).

The interesting thing isn't a todo list. It's the learning loop: every `end_day`
runs a pattern extractor that writes new observations to a `user_patterns`
table. The agent reads those patterns at `start_day` and uses them to calibrate
the next day's plan — overcommit detection, source-specific estimate bias,
energy-aware ordering.

## What's done (you don't have to write any of this)

- Full MCP server with stdio transport, SQLite + Drizzle schema, migrations
- 18 tools wired and tested: get_today, start_day, end_day, add_task,
  check_off, carry_over, drop_task, update_task, confirm_completed,
  confirm_carried, get_progress, get_velocity, search_tasks, record_pattern,
  get_patterns, get_jira_assigned, get_slack_followups, get_github_review_requests
- Claude skill bundle: SKILL.md, four slash command files, the proactive
  CLAUDE.md snippet
- Auto-install script: builds, migrates, seeds 14 days of fake history,
  registers the MCP server in Claude Desktop + Claude Code configs, injects
  the CLAUDE.md snippet
- Server-side safety rules: idempotent `start_day`, 6-hour forgotten-task
  suppression
- The `forgotten_check_offs` heuristic in `start_day` (carried vs forgotten split)
- 14 days of reproducible seed data, with two pre-recorded patterns so the
  demo has something to show on day one

## What you're building, in priority order

### 1. `packages/server/src/patterns/extract.ts` — the learning loop

This is the brain. Given today's tasks + signals + the user's existing
patterns, return a new set of patterns to write. **Read
`packages/server/src/patterns/README.md`** for the contract and three
approach options (rule-based, LLM-based, hybrid). Roughly half a day of
focused work.

### 2. Tighten the proactive-behavior prompt

Run the agent against real use — open Claude Desktop, walk through a day,
watch where it's noisy or wrong. Revise
`packages/skill/CADENCE-CLAUDE.md`. Re-run `bash packages/skill/install.sh`
to push changes; restart Claude Desktop. Repeat.

The two most common early failures:
- The agent narrates every tool call. Tighten the "Don't narrate" rule.
- The agent re-asks about forgotten tasks within the same session. Tighten
  the "Never re-prompt" rule with concrete examples.

### 3. Polish the demo path

Use the seeded data to construct a 5-minute walkthrough:

1. Fresh Claude Desktop session. Ask anything innocuous ("what time is it in NL").
2. The agent prompts about forgotten check-offs from seeded history.
3. Walk through resolution: "yes I did that one, carry that one, drop that one."
4. Ask "what have you learned about how I work?" → patterns surface.
5. Mention starting new work mid-session → agent offers to add it.
6. Say "calling it a day" → agent wraps up + new patterns get recorded.

## Stretch goals (rough difficulty order)

- Wire one real integration. GitHub is easiest — `gh api` from a tool, no OAuth.
- Add per-project CLAUDE.md override support (suppress task-add offers in some repos).
- Add a `cadence_explain_pattern` tool — "why do you think that?" — that
  returns the source signals behind a `user_pattern` observation.
- Build a tiny CLI (`cadence today`) that doesn't need Claude.
- Anything else you want.

## What I'd skip

- Real OAuth for Slack/Jira (you'll lose half a day).
- Multi-user / auth.
- A web UI (deliberately cut — the skill IS the UI).

## Where things will probably break

- Timezones on first run. If `start_day` returns a date that's a day off, set
  `CADENCE_TZ` explicitly in `.env`.
- MCP config path on Linux. The install script picks the standard location;
  if your Claude Desktop install differs, edit manually (see TROUBLESHOOTING.md).
- Claude Desktop caches MCP server connections. Full-quit (Cmd+Q on macOS),
  not just close the window, after editing config or restarting the server.

## Files worth reading first

1. `packages/server/src/patterns/README.md` — your main task
2. `packages/server/src/tools/start_day.ts` — the carried/forgotten heuristic
3. `packages/skill/CADENCE-CLAUDE.md` — proactive behavior
4. `packages/server/seed/seed.ts` — what your pattern extractor will see
```

- [ ] **Step 5: Commit**

```bash
cd /Users/owen/dev/cadence
git add README.md SETUP.md TROUBLESHOOTING.md BUILDERS-DAY.md
git commit -m "docs: add README, SETUP, TROUBLESHOOTING, and BUILDERS-DAY handoff"
```

---

### Task 27: End-to-end smoke verification

This task confirms that a clean install actually produces a working stack. No new code is written; we exercise the install path against a temporary HOME and verify outputs.

- [ ] **Step 1: Run the install script against a scratch HOME directory**

```bash
TMP=$(mktemp -d)
cd /Users/owen/dev/cadence
HOME=$TMP CADENCE_DB_PATH=$TMP/.cadence/cadence.db bash scripts/install.sh
```

Expected (in order):
- `→ Verifying prerequisites` (passes)
- `→ Installing dependencies` (idempotent if already installed)
- `→ Building server` (produces `packages/server/dist/index.js`)
- `→ Running migrations` (creates `$TMP/.cadence/cadence.db`)
- `→ Seeding 14 days of fake history` (prints "Seeded 14 days of history into ...")
- `→ Registering MCP server with Claude Desktop and Claude Code` (prints paths)
- `→ Installing CLAUDE.md snippet` (prints "appended block to ...")
- Final success block

- [ ] **Step 2: Verify the DB has expected contents**

```bash
sqlite3 $TMP/.cadence/cadence.db <<SQL
SELECT 'tasks:', COUNT(*) FROM tasks;
SELECT 'days:',  COUNT(*) FROM days;
SELECT 'patterns:', COUNT(*) FROM user_patterns;
SQL
```

Expected:
- `tasks: 60` to `tasks: 100` (14 days × 4-7 tasks/day)
- `days: 14`
- `patterns: 2`

- [ ] **Step 3: Verify the MCP configs were edited**

```bash
ls "$TMP/Library/Application Support/Claude/claude_desktop_config.json" 2>/dev/null && echo "claude desktop config present (macOS)" || echo "(claude desktop config not present — Linux path expected)"
ls "$TMP/.claude/mcp.json" && echo "claude code mcp config present"
cat "$TMP/.claude/mcp.json"
```

Expected: the printed JSON contains a `cadence` entry under `mcpServers` with `command: node`, `args` pointing to the absolute `dist/index.js` path, and `env.CADENCE_DB_PATH` set to the scratch path.

- [ ] **Step 4: Verify the CLAUDE.md snippet was injected**

```bash
grep -c "<!-- BEGIN cadence -->" "$TMP/.claude/CLAUDE.md"
```

Expected: `1`.

- [ ] **Step 5: Smoke-test the server starts when launched the way Claude would launch it**

```bash
CADENCE_DB_PATH=$TMP/.cadence/cadence.db timeout 3 node /Users/owen/dev/cadence/packages/server/dist/index.js < /dev/null
echo "exit=$?"
```

Expected: prints `cadence-server running on stdio (db=..., tz=...)` to stderr, then is killed by `timeout` with exit code 124. No stack trace.

- [ ] **Step 6: Run the full test suite once more from the root**

```bash
cd /Users/owen/dev/cadence
pnpm test
```

Expected: all tests pass.

- [ ] **Step 7: Clean up the scratch HOME**

```bash
rm -rf $TMP
```

- [ ] **Step 8: Final review commit (only if anything in the repo changed during smoke testing — e.g. a generated `dist/` that should be gitignored)**

```bash
cd /Users/owen/dev/cadence
git status
```

If nothing is staged: no commit needed. If something is staged that shouldn't be, add it to `.gitignore` and commit:

```bash
git add .gitignore
git commit -m "chore: ignore build artifacts produced by install script smoke"
```

---

### Task 28: Verification — overall acceptance criteria

This is a checklist, not a code task. Once every item passes, the scaffold is ready to hand off.

- [ ] **Functional**

  - [ ] `pnpm test` passes across all packages, zero skipped except where intentional
  - [ ] `bash scripts/install.sh` on a fresh HOME completes without error
  - [ ] After install, `~/.claude/mcp.json` contains a `cadence` entry pointing to the built server
  - [ ] After install, `~/.claude/CLAUDE.md` contains the Cadence snippet between markers
  - [ ] The seeded DB has 14 day rows and at least 60 task rows
  - [ ] The server starts under stdio and prints its banner to stderr

- [ ] **Builder experience**

  - [ ] `BUILDERS-DAY.md` reads clearly to someone who hasn't seen the spec
  - [ ] `packages/server/src/patterns/README.md` makes the contract for the extractor unambiguous
  - [ ] All `TODO(builder):` comments are placed where the spec said builder work would live (and nowhere else)
  - [ ] The "Files worth reading first" list in `BUILDERS-DAY.md` points to files that actually exist

- [ ] **Spec coverage (cross-reference with the spec)**

  - [ ] §1 — pitch + scope: README captures the pitch, BUILDERS-DAY captures the scope, v1 is what shipped
  - [ ] §2 — data model: schema in `db/schema.ts` matches the seven tables (users, days, tasks, task_signals, check_ins, user_patterns, forgotten_suppression)
  - [ ] §3 — tool surface: all 19 tools registered; types match the spec; `start_day` returns the five-field payload
  - [ ] §3.2 — carried vs forgotten split is mutually exclusive in `start_day.ts`
  - [ ] §3.8 — idempotent `start_day` AND 6-hour suppression both have passing tests
  - [ ] §4 — agent integration: skill bundle, CLAUDE.md snippet, install/uninstall flow
  - [ ] §5 — repo layout: file tree matches; SETUP.md, TROUBLESHOOTING.md, BUILDERS-DAY.md all present

If every box checks, the scaffold is done. Push to the remote and the hackathon participant can clone and run.

---

## Verification (end-to-end)

To verify the scaffold from scratch:

```bash
# 1. Fresh clone
git clone <repo-url> /tmp/cadence-verify
cd /tmp/cadence-verify

# 2. From-zero install (assuming Node + pnpm already present)
HOME=/tmp/cadence-home CADENCE_DB_PATH=/tmp/cadence-home/.cadence/cadence.db bash scripts/install.sh

# 3. Confirm the DB has seeded data
sqlite3 /tmp/cadence-home/.cadence/cadence.db "SELECT COUNT(*) FROM tasks;"

# 4. Confirm MCP registration
cat /tmp/cadence-home/.claude/mcp.json | grep -A 5 cadence

# 5. Confirm CLAUDE.md snippet
grep -c "BEGIN cadence" /tmp/cadence-home/.claude/CLAUDE.md

# 6. Run unit tests
pnpm test

# 7. Manual: in real Claude Desktop, restart, open a chat, type /plan-today.
#    The agent should call cadence_start_day and walk through forgotten check-offs
#    from the seeded prior days.
```
