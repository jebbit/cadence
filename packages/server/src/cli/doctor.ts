import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { platform, arch } from 'node:os';
import { spawnSync } from 'node:child_process';
import { count, desc, eq } from 'drizzle-orm';

import { config } from '../config.js';
import { type CadenceDb, initDb } from '../db/client.js';
import { runMigrations } from '../db/migrate.js';
import { days, tasks, taskSignals, userPatterns } from '../db/schema.js';
import { desktopConfigPath } from './desktop_config.js';
import { formatReport, type Section, type SectionLine } from './doctor_format.js';

function packageVersion(): string {
  // dist/cli/doctor.js → ../../package.json (package root)
  const here = dirname(fileURLToPath(import.meta.url));
  const pkgPath = resolve(here, '..', '..', 'package.json');

  try {
    const pkg = JSON.parse(readFileSync(pkgPath, 'utf8')) as { version?: string };
    return pkg.version ?? 'unknown';
  } catch {
    return 'unknown';
  }
}

function environmentSection(): Section {
  const nodeVersion = process.versions.node;
  const major = Number(nodeVersion.split('.')[0]);
  const nodeOk = major >= 20;
  const version = packageVersion();

  const lines: SectionLine[] = [
    { label: 'Node', value: `v${nodeVersion}`, ok: nodeOk },
    { label: 'Cadence', value: `@ofrusch/cadence@${version}`, ok: true },
    { label: 'Platform', value: `${platform()} (${arch()})` },
  ];

  return { name: 'Environment', status: nodeOk ? 'ok' : 'warn', lines };
}

function checkClaudeCodeRegistration(): SectionLine {
  const which = spawnSync('which', ['claude'], { encoding: 'utf8' });
  if (which.status !== 0) {
    return { label: 'Claude Code', value: 'not installed (claude CLI not on PATH)', ok: false };
  }

  const list = spawnSync('claude', ['mcp', 'list'], { encoding: 'utf8' });

  if (list.error || list.status !== 0) {
    const detail = list.error?.message ?? `exit ${list.status}`;
    return { label: 'Claude Code', value: `claude mcp list failed (${detail})`, ok: false };
  }

  const stdout = list.stdout ?? '';

  if (/^cadence:/m.test(stdout)) {
    const line = stdout.split('\n').find((l) => l.startsWith('cadence:')) ?? '';
    return { label: 'Claude Code', value: line.trim(), ok: true };
  }

  return { label: 'Claude Code', value: 'not registered (run install.sh or claude mcp add cadence …)', ok: false };
}

function checkClaudeDesktopRegistration(): SectionLine {
  const path = desktopConfigPath();
  if (!path) {
    return { label: 'Claude Desktop', value: 'n/a (unsupported platform)' };
  }
  if (!existsSync(path)) {
    return { label: 'Claude Desktop', value: 'not installed (no config file)', ok: false };
  }

  try {
    const parsed = JSON.parse(readFileSync(path, 'utf8')) as {
      mcpServers?: Record<string, unknown>;
    };

    if (parsed?.mcpServers && 'cadence' in parsed.mcpServers) {
      return { label: 'Claude Desktop', value: `registered (${path})`, ok: true };
    }

    return { label: 'Claude Desktop', value: 'not registered (run cadence-mcp install-desktop)', ok: false };
  } catch {
    return { label: 'Claude Desktop', value: `unreadable JSON at ${path}`, ok: false };
  }
}

function registrationSection(): Section {
  const lines = [checkClaudeCodeRegistration(), checkClaudeDesktopRegistration()];

  // ok === undefined (e.g. unsupported-platform Desktop) is neither ok nor fail —
  // it doesn't count against the section but also doesn't make it healthy alone.
  const anyOk = lines.some((l) => l.ok === true);
  const allOk = lines.every((l) => l.ok !== false);

  return {
    name: 'MCP registration',
    status: allOk ? 'ok' : anyOk ? 'warn' : 'fail',
    lines,
  };
}

function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;

  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

function lastActivity(db: CadenceDb): string | null {
  try {
    const lastSignal = db
      .select({ at: taskSignals.recordedAt })
      .from(taskSignals)
      .orderBy(desc(taskSignals.recordedAt))
      .limit(1)
      .get();

    const lastDone = db
      .select({ at: tasks.doneAt })
      .from(tasks)
      .where(eq(tasks.status, 'done'))
      .orderBy(desc(tasks.doneAt))
      .limit(1)
      .get();

    const candidates = [lastSignal?.at, lastDone?.at].filter(Boolean) as string[];

    if (candidates.length === 0) return null;

    candidates.sort();
    return candidates[candidates.length - 1]!;
  } catch {
    return null;
  }
}

export function databaseSectionForTest(dbPath: string): Section {
  if (!existsSync(dbPath)) {
    return {
      name: 'Database',
      status: 'warn',
      lines: [{ label: 'Path', value: `${dbPath} (missing — will be created on first run)`, ok: false }],
    };
  }

  try {
    const stat = statSync(dbPath);
    runMigrations(dbPath);
    const db = initDb(dbPath);

    const taskCount = db.select({ n: count() }).from(tasks).get()?.n ?? 0;
    const dayCount = db.select({ n: count() }).from(days).get()?.n ?? 0;
    const patternCount = db.select({ n: count() }).from(userPatterns).get()?.n ?? 0;
    const signalCount = db.select({ n: count() }).from(taskSignals).get()?.n ?? 0;

    const activity = lastActivity(db);

    const lines: SectionLine[] = [
      { label: 'Path', value: dbPath, ok: true },
      { label: 'Size', value: formatBytes(stat.size) },
      {
        label: 'Counts',
        value:
          `${taskCount} task${taskCount === 1 ? '' : 's'}, ` +
          `${dayCount} day${dayCount === 1 ? '' : 's'}, ` +
          `${patternCount} pattern${patternCount === 1 ? '' : 's'}, ` +
          `${signalCount} signal${signalCount === 1 ? '' : 's'}`,
      },
      { label: 'Last activity', value: activity ?? 'no activity recorded yet' },
    ];

    return { name: 'Database', status: 'ok', lines };
  } catch (err) {
    return {
      name: 'Database',
      status: 'fail',
      lines: [{ label: 'Path', value: `${dbPath} (error: ${(err as Error).message})`, ok: false }],
    };
  }
}

function databaseSection(): Section {
  return databaseSectionForTest(config.dbPath);
}

export async function runDoctor(): Promise<void> {
  const sections: Section[] = [
    environmentSection(),
    registrationSection(),
    databaseSection(),
  ];

  process.stdout.write(formatReport(sections));
}
