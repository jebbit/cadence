import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { platform, arch } from 'node:os';
import { spawnSync } from 'node:child_process';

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

export async function runDoctor(): Promise<void> {
  const sections: Section[] = [environmentSection(), registrationSection()];

  process.stdout.write(formatReport(sections));
}
