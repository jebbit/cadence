import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { homedir } from 'node:os';

export const BRIEF_COMMAND = 'cadence-mcp brief';

type HookCommand = { type: string; command?: string; timeout?: number };
type HookEntry = { matcher?: string; hooks?: HookCommand[] };
type Settings = { hooks?: Record<string, HookEntry[]> } & Record<string, unknown>;

export function claudeSettingsPath(): string {
  return process.env.CADENCE_CLAUDE_SETTINGS_PATH ?? join(homedir(), '.claude', 'settings.json');
}

export function hasBriefHook(settings: Settings): boolean {
  const entries = settings.hooks?.SessionStart ?? [];

  return entries.some((e) => (e.hooks ?? []).some((h) => h.command?.includes(BRIEF_COMMAND)));
}

/**
 * Idempotently adds the SessionStart brief hook to Claude Code settings.
 * Never clobbers a file it cannot parse — the caller reports and moves on.
 */
export function ensureSessionStartHook(path = claudeSettingsPath()): 'added' | 'present' | 'unparseable' {
  let settings: Settings = {};

  if (existsSync(path)) {
    try {
      settings = JSON.parse(readFileSync(path, 'utf8')) as Settings;
    } catch {
      return 'unparseable';
    }
  }

  if (hasBriefHook(settings)) return 'present';

  const sessionStart = settings.hooks?.SessionStart ?? [];

  const next: Settings = {
    ...settings,
    hooks: {
      ...settings.hooks,
      SessionStart: [
        ...sessionStart,
        {
          matcher: 'startup|clear|compact',
          hooks: [{ type: 'command', command: BRIEF_COMMAND, timeout: 15 }],
        },
      ],
    },
  };

  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify(next, null, 2) + '\n');

  return 'added';
}
