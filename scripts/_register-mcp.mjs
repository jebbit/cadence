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
