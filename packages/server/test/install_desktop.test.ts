import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

import { installDesktop, uninstallDesktop } from '../src/cli/install-desktop.js';

let scratch: string;
let configPath: string;

beforeEach(() => {
  scratch = mkdtempSync(join(tmpdir(), 'cadence-desktop-'));
  configPath = join(scratch, 'claude_desktop_config.json');
  process.env.CADENCE_DESKTOP_CONFIG_PATH = configPath;
});

afterEach(() => {
  delete process.env.CADENCE_DESKTOP_CONFIG_PATH;
  rmSync(scratch, { recursive: true, force: true });
});

describe('installDesktop', () => {
  it('creates the file with mcpServers.cadence when none exists', () => {
    const result = installDesktop();

    expect(result.ok).toBe(true);
    expect(result.path).toBe(configPath);

    const written = JSON.parse(readFileSync(configPath, 'utf8'));
    expect(written.mcpServers.cadence).toEqual({
      command: 'npx',
      args: ['-y', '@ofrusch/cadence'],
    });
  });

  it('preserves other mcpServers entries', () => {
    writeFileSync(configPath, JSON.stringify({
      mcpServers: { other: { command: 'node', args: ['x.js'] } },
    }));

    installDesktop();

    const written = JSON.parse(readFileSync(configPath, 'utf8'));
    expect(written.mcpServers.other).toEqual({ command: 'node', args: ['x.js'] });
    expect(written.mcpServers.cadence).toBeDefined();
  });

  it('is idempotent — second run produces the same file content', () => {
    installDesktop();
    const first = readFileSync(configPath, 'utf8');

    installDesktop();
    const second = readFileSync(configPath, 'utf8');

    expect(second).toBe(first);
  });

  it('exits non-zero and leaves the file alone on malformed JSON', () => {
    writeFileSync(configPath, 'not valid json{{{');

    const result = installDesktop();

    expect(result.ok).toBe(false);
    expect(readFileSync(configPath, 'utf8')).toBe('not valid json{{{');
  });

  it('preserves non-mcpServers top-level keys', () => {
    writeFileSync(configPath, JSON.stringify({
      theme: 'dark',
      mcpServers: { other: { command: 'node' } },
    }));

    installDesktop();

    const written = JSON.parse(readFileSync(configPath, 'utf8'));
    expect(written.theme).toBe('dark');
    expect(written.mcpServers.other).toEqual({ command: 'node' });
    expect(written.mcpServers.cadence).toBeDefined();
  });
});

describe('uninstallDesktop', () => {
  it('removes only the cadence entry', () => {
    writeFileSync(configPath, JSON.stringify({
      mcpServers: {
        cadence: { command: 'npx', args: ['-y', '@ofrusch/cadence'] },
        other: { command: 'node', args: ['x.js'] },
      },
    }));

    uninstallDesktop();

    const written = JSON.parse(readFileSync(configPath, 'utf8'));
    expect(written.mcpServers.cadence).toBeUndefined();
    expect(written.mcpServers.other).toEqual({ command: 'node', args: ['x.js'] });
  });

  it('is a no-op when there is no cadence entry', () => {
    writeFileSync(configPath, JSON.stringify({ mcpServers: { other: {} } }));
    const before = readFileSync(configPath, 'utf8');

    uninstallDesktop();

    expect(readFileSync(configPath, 'utf8')).toBe(before);
  });

  it('is a no-op when the file does not exist', () => {
    const result = uninstallDesktop();
    expect(result.ok).toBe(true);
  });
});
