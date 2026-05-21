import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

import { desktopConfigPath } from './desktop_config.js';

export type InstallDesktopResult = {
  ok: boolean;
  path: string | null;
  reason?: string;
};

const CADENCE_ENTRY = {
  command: 'npx',
  args: ['-y', '@ofrusch/cadence'],
};

type DesktopConfigFile = {
  mcpServers?: Record<string, unknown>;
  [key: string]: unknown;
};

function readDesktopConfig(path: string): { config: DesktopConfigFile | null; parseError: boolean } {
  try {
    const raw = readFileSync(path, 'utf8');
    const parsed = JSON.parse(raw);

    if (typeof parsed !== 'object' || parsed === null) {
      return { config: null, parseError: true };
    }

    return { config: parsed as DesktopConfigFile, parseError: false };
  } catch {
    return { config: null, parseError: true };
  }
}

function writeAtomic(path: string, content: string): void {
  // Ensure parent dir exists — install creates it on first run; uninstall is a no-op here.
  mkdirSync(dirname(path), { recursive: true });
  const tmp = `${path}.tmp`;
  writeFileSync(tmp, content);
  renameSync(tmp, path);
}

export function installDesktop(): InstallDesktopResult {
  const path = desktopConfigPath();

  if (!path) {
    console.error('Cadence: no known Claude Desktop config path for this platform.');
    console.error('  See https://github.com/jebbit/cadence#claude-desktop for manual setup.');
    return { ok: false, path: null, reason: 'no-platform' };
  }

  let config: DesktopConfigFile = {};

  if (existsSync(path)) {
    const read = readDesktopConfig(path);

    if (read.parseError) {
      console.error(`Cadence: ${path} is not valid JSON — refusing to overwrite.`);
      console.error('  Fix the file (or move it aside) and re-run.');
      return { ok: false, path, reason: 'parse-error' };
    }

    config = read.config ?? {};
  }

  const next: DesktopConfigFile = { ...config };
  const servers =
    next.mcpServers && typeof next.mcpServers === 'object'
      ? { ...(next.mcpServers as Record<string, unknown>) }
      : {};

  const wasAlready =
    (config.mcpServers as Record<string, unknown> | undefined)?.cadence !== undefined &&
    JSON.stringify((config.mcpServers as Record<string, unknown>).cadence) === JSON.stringify(CADENCE_ENTRY);

  servers.cadence = CADENCE_ENTRY;
  next.mcpServers = servers;

  writeAtomic(path, JSON.stringify(next, null, 2) + '\n');

  if (wasAlready) {
    console.log(`Cadence: already registered with Claude Desktop at ${path}`);
  } else {
    console.log(`Cadence: registered with Claude Desktop at ${path}`);
  }

  return { ok: true, path };
}

export function uninstallDesktop(): InstallDesktopResult {
  const path = desktopConfigPath();
  if (!path) return { ok: false, path: null, reason: 'no-platform' };

  if (!existsSync(path)) {
    console.log(`Cadence: no Claude Desktop config at ${path}; nothing to remove.`);
    return { ok: true, path };
  }

  const { config, parseError } = readDesktopConfig(path);
  if (parseError || !config) return { ok: false, path, reason: 'parse-error' };

  const servers = (config.mcpServers ?? {}) as Record<string, unknown>;

  if (!('cadence' in servers)) {
    console.log(`Cadence: no Cadence entry in ${path}; nothing to remove.`);
    return { ok: true, path };
  }

  const next: Record<string, unknown> = { ...servers };
  delete next.cadence;

  const merged: DesktopConfigFile = { ...config, mcpServers: next };
  writeAtomic(path, JSON.stringify(merged, null, 2) + '\n');
  console.log(`Cadence: removed Claude Desktop registration from ${path}`);

  return { ok: true, path };
}
