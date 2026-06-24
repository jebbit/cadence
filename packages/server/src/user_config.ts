import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { homedir } from 'node:os';

/**
 * User-level configuration for external integrations (Jira credentials, etc).
 * Lives at ~/.cadence/config.json. Env vars take precedence over the file —
 * the file is the persistent default, env vars are the override.
 *
 * The file is written with 0600 permissions because it may contain API
 * tokens. Reads tolerate missing/malformed JSON without crashing the server.
 */

export type JiraConfigFile = {
  base_url?: string;
  email?: string;
  token?: string;
  active_sprint_only?: boolean;
};

export type NudgeLevel = 'off' | 'low' | 'medium' | 'high';

export type UserConfigFile = {
  jira?: JiraConfigFile;
  nudges?: { level?: NudgeLevel };
};

export type JiraConfig = {
  baseUrl: string;
  email: string;
  token: string;
};

export type ConfigSource = 'env' | 'file' | 'none';

export function configPath(): string {
  // Honors $CADENCE_CONFIG_PATH so tests can sandbox.
  return process.env.CADENCE_CONFIG_PATH ?? join(homedir(), '.cadence', 'config.json');
}

function readFile(): UserConfigFile {
  const path = configPath();
  if (!existsSync(path)) return {};

  try {
    const raw = readFileSync(path, 'utf8');
    const parsed = JSON.parse(raw);
    return typeof parsed === 'object' && parsed !== null ? (parsed as UserConfigFile) : {};
  } catch {
    return {};
  }
}

function writeFileAtomic(next: UserConfigFile): void {
  const path = configPath();
  mkdirSync(dirname(path), { recursive: true });

  const tmp = `${path}.tmp`;
  writeFileSync(tmp, JSON.stringify(next, null, 2) + '\n', { mode: 0o600 });
  renameSync(tmp, path);

  // renameSync preserves the tmp file's mode, but be defensive.
  try {
    chmodSync(path, 0o600);
  } catch {
    // best-effort on platforms where chmod is a no-op
  }
}

export function readUserConfig(): UserConfigFile {
  return readFile();
}

export function writeUserConfig(patch: UserConfigFile): void {
  const current = readFile();
  const next: UserConfigFile = { ...current, ...patch };
  writeFileAtomic(next);
}

/**
 * Returns the effective Jira config plus where each field came from.
 * Env vars win field-by-field — a partial env override against a file is OK.
 */
export function getJiraConfig(): {
  config: JiraConfig | null;
  source: ConfigSource;
  missing: string[];
} {
  const file = readFile().jira ?? {};

  const baseUrl = process.env.CADENCE_JIRA_BASE_URL ?? file.base_url;
  const email = process.env.CADENCE_JIRA_EMAIL ?? file.email;
  const token = process.env.CADENCE_JIRA_TOKEN ?? file.token;

  const missing: string[] = [];
  if (!baseUrl) missing.push('Set the Jira base URL (e.g. https://your-org.atlassian.net) — run /cadence-setup or pass CADENCE_JIRA_BASE_URL');
  if (!email) missing.push('Set your Atlassian email — run /cadence-setup or pass CADENCE_JIRA_EMAIL');
  if (!token) missing.push('Set an API token from https://id.atlassian.com/manage-profile/security/api-tokens — run /cadence-setup or pass CADENCE_JIRA_TOKEN');

  if (missing.length > 0) {
    return { config: null, source: 'none', missing };
  }

  const envSet =
    !!process.env.CADENCE_JIRA_BASE_URL ||
    !!process.env.CADENCE_JIRA_EMAIL ||
    !!process.env.CADENCE_JIRA_TOKEN;

  return {
    config: { baseUrl: baseUrl!.replace(/\/+$/, ''), email: email!, token: token! },
    source: envSet ? 'env' : 'file',
    missing: [],
  };
}

export function clearJira(): void {
  const current = readFile();
  const next = { ...current };
  delete next.jira;
  writeFileAtomic(next);
}

export function setJira(jira: JiraConfigFile): void {
  const current = readFile();
  const merged = { ...current.jira, ...jira };
  writeUserConfig({ jira: merged });
}

/** Returns whether the env vars are forcing the override. Used by set-credentials to warn. */
export function jiraEnvOverridesActive(): boolean {
  return (
    !!process.env.CADENCE_JIRA_BASE_URL ||
    !!process.env.CADENCE_JIRA_EMAIL ||
    !!process.env.CADENCE_JIRA_TOKEN
  );
}

/**
 * Effective active-sprint-only flag. Env var wins over the file; defaults to
 * true so existing installs (and fresh ones) filter to the active sprint.
 */
export function getJiraActiveSprintOnly(): boolean {
  const env = process.env.CADENCE_JIRA_ACTIVE_SPRINT_ONLY;

  if (env !== undefined) return env === '1' || env.toLowerCase() === 'true';

  const file = readUserConfig().jira ?? {};

  return file.active_sprint_only ?? true;
}

const NUDGE_LEVELS: NudgeLevel[] = ['off', 'low', 'medium', 'high'];

export function getNudgeLevel(): NudgeLevel {
  const level = readUserConfig().nudges?.level;

  return level && NUDGE_LEVELS.includes(level) ? level : 'medium';
}

export function setNudgeLevel(level: NudgeLevel): void {
  writeUserConfig({ nudges: { level } });
}
