#!/usr/bin/env node
// Idempotently registers Cadence as an MCP server for:
//   - Claude Desktop: direct write to claude_desktop_config.json (no CLI exists).
//   - Claude Code:    via `claude mcp add` (the only supported way; Claude Code
//                     stores user-scope MCPs in ~/.claude.json, not in any
//                     standalone file we should hand-edit).
//
// Usage: node _register-mcp.mjs <server_entry_path> <db_path>

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { homedir, platform } from 'node:os';
import { spawnSync } from 'node:child_process';

const [, , serverEntry, dbPath] = process.argv;

if (!serverEntry || !dbPath) {
  console.error('usage: _register-mcp.mjs <server_entry_path> <db_path>');
  process.exit(1);
}

// ─── 1. Claude Desktop (file-based config) ───
const desktopPath =
  platform() === 'darwin'
    ? `${homedir()}/Library/Application Support/Claude/claude_desktop_config.json`
    : platform() === 'linux'
      ? `${homedir()}/.config/Claude/claude_desktop_config.json`
      : null;

if (desktopPath) {
  let config = { mcpServers: {} };

  if (existsSync(desktopPath)) {
    try {
      config = JSON.parse(readFileSync(desktopPath, 'utf8'));
    } catch {
      console.error(`  ! failed to parse ${desktopPath} — skipping Claude Desktop`);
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

  mkdirSync(dirname(desktopPath), { recursive: true });
  writeFileSync(desktopPath, JSON.stringify(config, null, 2));

  console.log(`  ✓ Claude Desktop: ${desktopPath}`);
}

// ─── 2. Claude Code (via `claude mcp add` CLI) ───
const claudeBin = spawnSync('which', ['claude']).stdout.toString().trim();

if (!claudeBin) {
  console.error('  ! Claude Code CLI not on PATH — skipping (install Claude Code first)');
  process.exit(0);
}

// `claude mcp add` errors if the name already exists, so remove first.
spawnSync(claudeBin, ['mcp', 'remove', '--scope', 'user', 'cadence'], {
  stdio: 'ignore',
});

const add = spawnSync(
  claudeBin,
  [
    'mcp',
    'add',
    'cadence',
    '--scope',
    'user',
    '--env',
    `CADENCE_DB_PATH=${dbPath}`,
    '--',
    'node',
    serverEntry,
  ],
  { stdio: 'inherit' },
);

if (add.status === 0) {
  console.log('  ✓ Claude Code (user scope)');
} else {
  console.error('  ! Claude Code: `claude mcp add` failed');
  process.exit(1);
}
