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
