import { describe, expect, it, beforeEach } from 'vitest';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { ensureSessionStartHook } from '../src/cli/install-hooks.js';

let settingsPath: string;

beforeEach(() => {
  settingsPath = join(mkdtempSync(join(tmpdir(), 'cadence-hooks-')), 'settings.json');
});

describe('ensureSessionStartHook', () => {
  it('creates the settings file with the brief hook', () => {
    expect(ensureSessionStartHook(settingsPath)).toBe('added');

    const parsed = JSON.parse(readFileSync(settingsPath, 'utf8'));
    const entry = parsed.hooks.SessionStart[0];

    expect(entry.matcher).toBe('startup|clear|compact');
    expect(entry.hooks[0].command).toBe('cadence-mcp brief');
  });

  it('is idempotent and preserves unrelated settings and hooks', () => {
    writeFileSync(
      settingsPath,
      JSON.stringify({
        model: 'opus',
        hooks: { SessionStart: [{ hooks: [{ type: 'command', command: 'echo hi' }] }] },
      }),
    );

    expect(ensureSessionStartHook(settingsPath)).toBe('added');
    expect(ensureSessionStartHook(settingsPath)).toBe('present');

    const parsed = JSON.parse(readFileSync(settingsPath, 'utf8'));

    expect(parsed.model).toBe('opus');
    expect(parsed.hooks.SessionStart).toHaveLength(2);
    expect(parsed.hooks.SessionStart[0]).toEqual({ hooks: [{ type: 'command', command: 'echo hi' }] });
  });

  it('refuses to clobber unparseable settings', () => {
    writeFileSync(settingsPath, '{not json');

    expect(ensureSessionStartHook(settingsPath)).toBe('unparseable');
    expect(readFileSync(settingsPath, 'utf8')).toBe('{not json');
  });
});
