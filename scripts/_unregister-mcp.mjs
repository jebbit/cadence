#!/usr/bin/env node
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir, platform } from 'node:os';
import { spawnSync } from 'node:child_process';

// 1. Claude Desktop (file-based config) ─
const desktopPath =
  platform() === 'darwin'
    ? `${homedir()}/Library/Application Support/Claude/claude_desktop_config.json`
    : platform() === 'linux'
      ? `${homedir()}/.config/Claude/claude_desktop_config.json`
      : null;

if (desktopPath && existsSync(desktopPath)) {
  try {
    const config = JSON.parse(readFileSync(desktopPath, 'utf8'));

    if (config.mcpServers && 'cadence' in config.mcpServers) {
      delete config.mcpServers.cadence;
      writeFileSync(desktopPath, JSON.stringify(config, null, 2));
      console.log(`  ✓ removed cadence from ${desktopPath}`);
    }
  } catch {
    console.error(`  ! failed to parse ${desktopPath} — skipping`);
  }
}

// 2. Claude Code (via CLI) ─
const claudeBin = spawnSync('which', ['claude']).stdout.toString().trim();

if (claudeBin) {
  const remove = spawnSync(claudeBin, ['mcp', 'remove', '--scope', 'user', 'cadence'], {
    stdio: 'inherit',
  });

  if (remove.status === 0) {
    console.log('  ✓ removed cadence from Claude Code (user scope)');
  }
}
