import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { integrationsSectionForTest } from '../src/cli/doctor.js';

const ENVS = ['CADENCE_JIRA_BASE_URL', 'CADENCE_JIRA_EMAIL', 'CADENCE_JIRA_TOKEN', 'CADENCE_CONFIG_PATH'];

beforeEach(() => {
  ENVS.forEach((k) => delete process.env[k]);
  process.env.CADENCE_DISABLE_GH = '1';
  process.env.CADENCE_CONFIG_PATH = '/nonexistent/cadence-doctor.json';
});

afterEach(() => {
  ENVS.forEach((k) => delete process.env[k]);
  delete process.env.CADENCE_DISABLE_GH;
  vi.restoreAllMocks();
});

describe('doctor integrations section', () => {
  it('reports both as not configured when nothing is set', async () => {
    const section = await integrationsSectionForTest();

    expect(section.lines).toHaveLength(2);
    expect(section.lines.find((l) => l.label === 'GitHub (gh)')?.ok).toBe(false);
    expect(section.lines.find((l) => l.label === 'Jira')?.ok).toBe(false);
  });

  it('reports Jira ok when /myself returns 200', async () => {
    process.env.CADENCE_JIRA_BASE_URL = 'https://x.atlassian.net';
    process.env.CADENCE_JIRA_EMAIL = 'a@b.com';
    process.env.CADENCE_JIRA_TOKEN = 'tok';

    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ accountId: 'abc' }), { status: 200 }),
    );

    const section = await integrationsSectionForTest();

    expect(section.lines.find((l) => l.label === 'Jira')?.ok).toBe(true);
  });

  it('reports Jira fail on 401', async () => {
    process.env.CADENCE_JIRA_BASE_URL = 'https://x.atlassian.net';
    process.env.CADENCE_JIRA_EMAIL = 'a@b.com';
    process.env.CADENCE_JIRA_TOKEN = 'tok';

    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('', { status: 401 }));

    const section = await integrationsSectionForTest();
    const jira = section.lines.find((l) => l.label === 'Jira')!;
    expect(jira.ok).toBe(false);
    expect(jira.value).toContain('401');
    expect(jira.value).toContain('https://x.atlassian.net');
  });

  it('reports Jira fail on timeout', async () => {
    process.env.CADENCE_JIRA_BASE_URL = 'https://x.atlassian.net';
    process.env.CADENCE_JIRA_EMAIL = 'a@b.com';
    process.env.CADENCE_JIRA_TOKEN = 'tok';

    vi.spyOn(globalThis, 'fetch').mockImplementation((_url, init) => {
      const signal = (init as RequestInit | undefined)?.signal;
      return new Promise((_resolve, reject) => {
        signal?.addEventListener('abort', () => {
          reject(new DOMException('aborted', 'AbortError'));
        });
      });
    });

    const section = await integrationsSectionForTest({ jiraTimeoutMs: 50 });
    const jira = section.lines.find((l) => l.label === 'Jira')!;
    expect(jira.ok).toBe(false);
    expect(jira.value).toMatch(/timeout/i);
  });

  it('never echoes the Jira token', async () => {
    process.env.CADENCE_JIRA_BASE_URL = 'https://x.atlassian.net';
    process.env.CADENCE_JIRA_EMAIL = 'a@b.com';
    process.env.CADENCE_JIRA_TOKEN = 'super-secret-token';

    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('', { status: 401 }));

    const section = await integrationsSectionForTest();
    expect(JSON.stringify(section)).not.toContain('super-secret-token');
  });
});
