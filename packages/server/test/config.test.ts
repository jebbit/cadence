import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

import {
  clearJira,
  configPath,
  getJiraActiveSprintOnly,
  getJiraConfig,
  getNudgeLevel,
  jiraEnvOverridesActive,
  readUserConfig,
  setJira,
  setNudgeLevel,
} from '../src/user_config.js';
import { handleSetJiraCredentials } from '../src/tools/cadence_set_jira_credentials.js';
import { handleClearJiraCredentials } from '../src/tools/cadence_clear_jira_credentials.js';

let scratch: string;
let path: string;

const env = {
  base: 'CADENCE_JIRA_BASE_URL',
  email: 'CADENCE_JIRA_EMAIL',
  token: 'CADENCE_JIRA_TOKEN',
  cfg: 'CADENCE_CONFIG_PATH',
};

beforeEach(() => {
  scratch = mkdtempSync(join(tmpdir(), 'cadence-cfg-'));
  path = join(scratch, 'config.json');
  process.env[env.cfg] = path;
  delete process.env[env.base];
  delete process.env[env.email];
  delete process.env[env.token];
});

afterEach(() => {
  delete process.env[env.cfg];
  delete process.env[env.base];
  delete process.env[env.email];
  delete process.env[env.token];
  rmSync(scratch, { recursive: true, force: true });
});

describe('user_config — file storage', () => {
  it('reports missing when the file does not exist and no env is set', () => {
    const { config, source, missing } = getJiraConfig();

    expect(config).toBeNull();
    expect(source).toBe('none');
    expect(missing.length).toBe(3);
  });

  it('setJira writes a 0600 file and getJiraConfig reads it back', () => {
    setJira({ base_url: 'https://x.atlassian.net', email: 'a@b.com', token: 'tok' });

    const stat = statSync(path);
    // chmod is best-effort on some platforms; assert the lower 9 bits at most.
    expect(stat.mode & 0o077).toBe(0);

    const { config, source } = getJiraConfig();
    expect(config).toEqual({ baseUrl: 'https://x.atlassian.net', email: 'a@b.com', token: 'tok' });
    expect(source).toBe('file');
  });

  it('env vars override the file field-by-field', () => {
    setJira({ base_url: 'https://from-file.atlassian.net', email: 'file@b.com', token: 'file-tok' });

    process.env[env.token] = 'env-tok';

    const { config, source } = getJiraConfig();
    expect(config?.token).toBe('env-tok');
    expect(config?.email).toBe('file@b.com');
    expect(source).toBe('env');
    expect(jiraEnvOverridesActive()).toBe(true);
  });

  it('tolerates malformed JSON without crashing', () => {
    writeFileSync(path, 'not json');

    expect(readUserConfig()).toEqual({});

    const { config, missing } = getJiraConfig();
    expect(config).toBeNull();
    expect(missing.length).toBe(3);
  });

  it('clearJira removes the jira block without touching other config', () => {
    setJira({ base_url: 'https://x.atlassian.net', email: 'a@b.com', token: 'tok' });

    // Inject another key to verify it survives.
    const raw = readFileSync(path, 'utf8');
    writeFileSync(path, raw.replace(/}\s*$/, ', "other": "kept"}'));

    clearJira();

    const after = readUserConfig() as { jira?: unknown; other?: unknown };
    expect(after.jira).toBeUndefined();
    expect(after.other).toBe('kept');
  });
});

describe('cadence_set_jira_credentials / cadence_clear_jira_credentials', () => {
  const ctx = { tz: 'UTC', userId: 'test-user' };

  it('persists credentials, returns masked payload, never echoes the token', () => {
    const result = handleSetJiraCredentials(ctx, {
      base_url: 'https://x.atlassian.net/',
      email: 'a@b.com',
      token: 'super-secret-token',
    });

    expect(result.ok).toBe(true);
    expect(result.config_path).toBe(configPath());
    expect(result.masked).toEqual({
      base_url: 'https://x.atlassian.net',
      email: 'a@b.com',
      token_length: 'super-secret-token'.length,
      active_sprint_only: true,
    });
    // Sanity: the token must not appear anywhere in the result.
    expect(JSON.stringify(result)).not.toContain('super-secret-token');

    const { config } = getJiraConfig();
    expect(config?.token).toBe('super-secret-token');
  });

  it('warns when env vars are also set', () => {
    process.env[env.token] = 'env-tok';
    const result = handleSetJiraCredentials(ctx, {
      base_url: 'https://x.atlassian.net',
      email: 'a@b.com',
      token: 'tok',
    });

    expect(result.warnings.length).toBeGreaterThan(0);
    expect(result.warnings[0]).toMatch(/env vars/i);
  });

  it('clears the jira block', () => {
    handleSetJiraCredentials(ctx, {
      base_url: 'https://x.atlassian.net',
      email: 'a@b.com',
      token: 'tok',
    });

    const result = handleClearJiraCredentials(ctx, {});

    expect(result.ok).toBe(true);
    expect(getJiraConfig().config).toBeNull();
  });
});

describe('getJiraActiveSprintOnly', () => {
  const KEY = 'CADENCE_JIRA_ACTIVE_SPRINT_ONLY';

  beforeEach(() => {
    delete process.env[KEY];
  });

  it('defaults to true when nothing is set', () => {
    process.env.CADENCE_CONFIG_PATH = '/nonexistent/cadence-test-config.json';
    expect(getJiraActiveSprintOnly()).toBe(true);
  });

  it('reads false from the config file', () => {
    const dir = mkdtempSync(join(tmpdir(), 'cadence-cfg-'));
    const path = join(dir, 'config.json');
    writeFileSync(path, JSON.stringify({ jira: { active_sprint_only: false } }));
    process.env.CADENCE_CONFIG_PATH = path;
    expect(getJiraActiveSprintOnly()).toBe(false);
  });

  it('env var overrides the file', () => {
    const dir = mkdtempSync(join(tmpdir(), 'cadence-cfg-'));
    const path = join(dir, 'config.json');
    writeFileSync(path, JSON.stringify({ jira: { active_sprint_only: false } }));
    process.env.CADENCE_CONFIG_PATH = path;
    process.env[KEY] = '1';
    expect(getJiraActiveSprintOnly()).toBe(true);
  });
});

describe('nudge level', () => {
  it('defaults to medium', () => {
    const prev = process.env.CADENCE_CONFIG_PATH;
    try {
      process.env.CADENCE_CONFIG_PATH = '/nonexistent/cadence-test-config.json';
      expect(getNudgeLevel()).toBe('medium');
    } finally {
      if (prev === undefined) delete process.env.CADENCE_CONFIG_PATH;
      else process.env.CADENCE_CONFIG_PATH = prev;
    }
  });

  it('round-trips through setNudgeLevel', () => {
    const dir = mkdtempSync(join(tmpdir(), 'cadence-nudge-'));
    const prev = process.env.CADENCE_CONFIG_PATH;
    try {
      process.env.CADENCE_CONFIG_PATH = join(dir, 'config.json');
      setNudgeLevel('high');
      expect(getNudgeLevel()).toBe('high');
    } finally {
      if (prev === undefined) delete process.env.CADENCE_CONFIG_PATH;
      else process.env.CADENCE_CONFIG_PATH = prev;
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
