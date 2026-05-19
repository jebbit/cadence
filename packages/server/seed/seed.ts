#!/usr/bin/env tsx
/**
 * Seed the Cadence DB with reproducible fake history.
 *
 * Run: `pnpm seed` (from packages/server/)
 *
 * Produces ~14 days of tasks with a realistic mix of statuses, sources,
 * categories, and size estimates so the pattern extractor has something
 * to chew on and the agent has something to surface during a demo.
 */
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { eq } from 'drizzle-orm';

import { config } from '../src/config.js';
import { initDb, getDb } from '../src/db/client.js';
import { runMigrations } from '../src/db/migrate.js';
import {
  checkIns,
  days,
  forgottenSuppression,
  taskSignals,
  tasks,
  userPatterns,
  users,
} from '../src/db/schema.js';
import { newId } from '../src/domain/ids.js';
import { daysAgo, nowIso, todayInTz } from '../src/domain/time.js';

const SEED = 0xcade;
const HISTORY_DAYS = 14;
const SEED_USER_NAME = 'me';

type Rng = () => number;

function makeRng(seedValue: number): Rng {
  let s = seedValue >>> 0;

  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;

    return s / 0xffffffff;
  };
}

function pick<T>(rng: Rng, arr: readonly T[]): T {
  return arr[Math.floor(rng() * arr.length)]!;
}

function rngInt(rng: Rng, min: number, maxExclusive: number): number {
  return Math.floor(rng() * (maxExclusive - min)) + min;
}

const SOURCES = ['user', 'jira', 'slack', 'github', 'agent-suggested'] as const;
type Source = (typeof SOURCES)[number];

const SIZES = ['xs', 's', 'm', 'l', 'xl'] as const;
type Size = (typeof SIZES)[number];

const SAMPLE_TASKS: Array<{ text: string; source: Source; category: string }> = [
  { text: 'Finish OIDC auth migration', source: 'jira', category: 'deep-work' },
  { text: 'Investigate flaky checkout test', source: 'jira', category: 'debug' },
  { text: 'Write Q2 retrospective notes', source: 'jira', category: 'writing' },
  { text: 'Bump Node base image to 20 LTS', source: 'jira', category: 'admin' },
  { text: 'Review cart-recovery email PR', source: 'github', category: 'code-review' },
  { text: 'Tailwind 4.0 bump review', source: 'github', category: 'code-review' },
  { text: 'Reply on empty-state mocks thread', source: 'slack', category: 'comms' },
  { text: 'Weigh in on ingest retry policy', source: 'slack', category: 'comms' },
  { text: 'RSVP for Builders Day', source: 'slack', category: 'admin' },
  { text: 'Draft launch plan for Cadence', source: 'user', category: 'writing' },
  { text: 'Pair with Sam on auth refactor', source: 'user', category: 'deep-work' },
  { text: 'Prep agenda for staff meeting', source: 'user', category: 'meeting-prep' },
  { text: 'Read Anthropic MCP changelog', source: 'user', category: 'research' },
  { text: 'Refile follow-up emails', source: 'user', category: 'admin' },
];

const STATUS_DECK = [
  'done', 'done', 'done', 'done', 'done', 'done', 'done', 'done', 'done',
  'done', 'done', 'done', 'done',
  'carried', 'carried', 'carried', 'carried',
  'dropped', 'dropped',
  'planned',
] as const;

type Status = (typeof STATUS_DECK)[number];

function chooseStatus(rng: Rng): Status {
  return pick(rng, STATUS_DECK);
}

function chooseSizeEstimate(rng: Rng, category: string): Size {
  if (category === 'admin' || category === 'comms') return pick(rng, ['xs', 's', 's'] as const);
  if (category === 'deep-work' || category === 'debug') return pick(rng, ['m', 'l', 'l', 'xl'] as const);

  return pick(rng, SIZES);
}

function chooseSizeActual(rng: Rng, est: Size): Size {
  const idx = SIZES.indexOf(est);
  const drift = rngInt(rng, -1, 2);
  const clamped = Math.max(0, Math.min(SIZES.length - 1, idx + drift));

  return SIZES[clamped]!;
}

function wipeSeedUser(): void {
  const db = getDb();
  const existing = db.select().from(users).where(eq(users.name, SEED_USER_NAME)).get();
  if (!existing) return;

  const dayRows = db.select().from(days).where(eq(days.userId, existing.id)).all();

  dayRows.forEach((d) => {
    const dayTasks = db.select().from(tasks).where(eq(tasks.dayId, d.id)).all();

    dayTasks.forEach((t) => {
      db.delete(forgottenSuppression).where(eq(forgottenSuppression.taskId, t.id)).run();
      db.delete(taskSignals).where(eq(taskSignals.taskId, t.id)).run();
    });

    db.delete(tasks).where(eq(tasks.dayId, d.id)).run();
    db.delete(checkIns).where(eq(checkIns.dayId, d.id)).run();
  });

  db.delete(days).where(eq(days.userId, existing.id)).run();
  db.delete(userPatterns).where(eq(userPatterns.userId, existing.id)).run();
  db.delete(users).where(eq(users.id, existing.id)).run();
}

function main(): void {
  mkdirSync(dirname(config.dbPath), { recursive: true });
  runMigrations(config.dbPath);
  initDb(config.dbPath);

  wipeSeedUser();

  const db = getDb();
  const rng = makeRng(SEED);
  const userId = newId();

  db.insert(users).values({ id: userId, name: SEED_USER_NAME, timezone: config.tz }).run();

  const today = todayInTz(config.tz);

  const dayRows = Array.from({ length: HISTORY_DAYS }, (_, i) => {
    const date = daysAgo(today, HISTORY_DAYS - i);
    const id = newId();
    const isToday = i === HISTORY_DAYS - 1;

    db.insert(days)
      .values({
        id,
        userId,
        date,
        startedAt: isToday ? null : nowIso(),
        endedAt: isToday ? null : nowIso(),
        reflectionNotes: null,
      })
      .run();

    return { id, date, isToday };
  });

  dayRows.forEach(({ id: dayId, date, isToday }) => {
    const n = rngInt(rng, 4, 8);

    Array.from({ length: n }).forEach(() => {
      const template = pick(rng, SAMPLE_TASKS);
      const sizeEstimate = chooseSizeEstimate(rng, template.category);

      // For "today" leave a few items planned/in-progress so the demo has work.
      const status: Status = isToday ? (rng() < 0.5 ? 'planned' : 'done') : chooseStatus(rng);

      const taskId = newId();
      const carryCount = status === 'carried' ? rngInt(rng, 1, 4) : 0;
      const carryReasons =
        carryCount > 0
          ? JSON.stringify(
              Array.from({ length: carryCount }, (_, j) => ({
                date: daysAgo(date, carryCount - j),
                reason: pick(rng, [
                  'ran out of time',
                  'blocked on review',
                  'context-switched',
                  'lower priority today',
                ]),
              })),
            )
          : '[]';
      const sizeActual = status === 'done' ? chooseSizeActual(rng, sizeEstimate) : null;
      const doneAt = status === 'done' ? nowIso() : null;

      db.insert(tasks)
        .values({
          id: taskId,
          userId,
          dayId,
          originDayId: dayId,
          source: template.source,
          externalRef: template.source === 'jira' ? `PROJ-${rngInt(rng, 100, 999)}` : null,
          text: template.text,
          sizeEstimate,
          sizeActual,
          category: template.category,
          energyTag: null,
          status,
          carryCount,
          carryReasons,
          doneAt,
        })
        .run();

      db.insert(taskSignals)
        .values({
          id: newId(),
          taskId,
          kind: 'estimate',
          value: JSON.stringify({ size: sizeEstimate }),
          recordedAt: nowIso(),
        })
        .run();

      if (status === 'done') {
        db.insert(taskSignals)
          .values({
            id: newId(),
            taskId,
            kind: 'completion',
            value: JSON.stringify({
              size_actual: sizeActual,
              on_time: true,
              retroactive: false,
            }),
            recordedAt: nowIso(),
          })
          .run();
      }

      if (status === 'carried' && carryCount > 0) {
        db.insert(taskSignals)
          .values({
            id: newId(),
            taskId,
            kind: 'carry',
            value: JSON.stringify({ reason: 'seeded' }),
            recordedAt: nowIso(),
          })
          .run();
      }
    });
  });

  // A starter pattern so day one isn't empty.
  db.insert(userPatterns)
    .values({
      id: newId(),
      userId,
      patternKey: 'category:code-review',
      patternKind: 'velocity',
      sampleSize: 8,
      observation:
        'Code reviews you size as "m" usually finish the same day — quick wins in the morning.',
      confidence: 0.78,
      computedAt: nowIso(),
    })
    .run();

  console.log(`Seeded ${HISTORY_DAYS} days of fake history at ${config.dbPath}`);
}

main();
