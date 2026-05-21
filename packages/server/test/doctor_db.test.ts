import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

import { databaseSectionForTest } from '../src/cli/doctor.js';
import { initDb } from '../src/db/client.js';
import { runMigrations } from '../src/db/migrate.js';
import { days, tasks, users } from '../src/db/schema.js';
import { newId } from '../src/domain/ids.js';

let scratch: string;
let dbPath: string;
let userId: string;
let dayId: string;

beforeEach(() => {
  scratch = mkdtempSync(join(tmpdir(), 'cadence-doctor-db-'));
  dbPath = join(scratch, 'cadence.db');
  runMigrations(dbPath);
  const db = initDb(dbPath);

  userId = newId();
  dayId = newId();
  db.insert(users).values({ id: userId, name: 'me', timezone: 'UTC' }).run();
  db.insert(days).values({ id: dayId, userId, date: '2026-05-21' }).run();
});

afterEach(() => {
  rmSync(scratch, { recursive: true, force: true });
});

describe('doctor database section', () => {
  it('reports row counts and OK when the DB has data', () => {
    const db = initDb(dbPath);
    db.insert(tasks).values({
      id: newId(),
      userId,
      dayId,
      originDayId: dayId,
      source: 'user',
      text: 'one',
      status: 'planned',
      carryCount: 0,
    }).run();

    const section = databaseSectionForTest(dbPath);

    expect(section.status).toBe('ok');
    const labels = section.lines.map((l) => l.label);
    expect(labels).toContain('Path');
    expect(labels).toContain('Counts');
    const counts = section.lines.find((l) => l.label === 'Counts')!;
    expect(counts.value).toMatch(/1 task/);
  });

  it('reports warn when the DB file does not exist', () => {
    const section = databaseSectionForTest(join(scratch, 'missing.db'));

    expect(section.status).toBe('warn');
    expect(section.lines[0]!.value).toMatch(/missing/i);
  });

  it('reports "no activity recorded yet" on an empty-but-valid DB', () => {
    // beforeEach already set up the schema and a `users` row, no tasks/signals.
    const section = databaseSectionForTest(dbPath);

    expect(section.status).toBe('ok');
    const activity = section.lines.find((l) => l.label === 'Last activity')!;
    expect(activity.value).toBe('no activity recorded yet');

    const counts = section.lines.find((l) => l.label === 'Counts')!;
    expect(counts.value).toBe('0 tasks, 1 day, 0 patterns, 0 signals');
  });

  it('reports status=fail when the DB file is corrupt', () => {
    const corruptPath = join(scratch, 'corrupt.db');
    writeFileSync(corruptPath, 'this is not a sqlite database');

    const section = databaseSectionForTest(corruptPath);

    expect(section.status).toBe('fail');
    expect(section.lines[0]!.label).toBe('Path');
    expect(section.lines[0]!.value).toContain('error:');
  });
});
