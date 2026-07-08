import { spawnSync } from 'node:child_process';
import { getJiraConfig } from '../user_config.js';
import { checkGithubConfig } from '../tools/get_github_review_requests.js';
import type { EvidenceChecker, EvidenceCheckers, EvidenceFinding } from './evidence.js';

export const EVIDENCE_TIMEOUT_MS = 2500;

type JiraStatusRow = {
  key: string;
  fields: { status: { name: string; statusCategory?: { key: string } } };
};

/**
 * A valid Jira issue key (PROJECT-123). Guards against interpolating an
 * arbitrary external_ref into the JQL `key in (...)` clause — a task's ref is
 * usually a real key but can be set to any string via cadence_add_task.
 */
export function isJiraKey(ref: string): boolean {
  return /^[A-Z][A-Z0-9]+-\d+$/.test(ref);
}

function jiraChecker(): EvidenceChecker | undefined {
  const { config } = getJiraConfig();

  if (!config) return undefined;

  return async (refs: string[]) => {
    const keys = refs.filter((r) => isJiraKey(r));

    if (keys.length === 0) return new Map();

    const auth = Buffer.from(`${config.email}:${config.token}`).toString('base64');
    const jql = `key in (${keys.join(',')})`;
    const url =
      `${config.baseUrl}/rest/api/3/search/jql` +
      `?jql=${encodeURIComponent(jql)}&fields=status&maxResults=${keys.length}`;

    const response = await fetch(url, {
      headers: { Authorization: `Basic ${auth}`, Accept: 'application/json' },
      signal: AbortSignal.timeout(EVIDENCE_TIMEOUT_MS),
    });

    if (!response.ok) return new Map();

    const payload = (await response.json()) as { issues?: JiraStatusRow[] };

    return (payload.issues ?? []).reduce((acc, row) => {
      acc.set(row.key, {
        ref: row.key,
        done: row.fields.status.statusCategory?.key === 'done',
        summary: `Jira ${row.key} → ${row.fields.status.name}`,
      });

      return acc;
    }, new Map<string, EvidenceFinding>());
  };
}

/**
 * Accepts only a real GitHub PR URL (github.com host, /pull/<n> path). Rejects
 * anything else — including refs that would smuggle flags into `gh` (leading
 * dash) — before the value is ever handed to spawnSync.
 */
function isGithubPrUrl(url: string): boolean {
  try {
    const parsed = new URL(url);

    return (
      parsed.protocol === 'https:' &&
      (parsed.hostname === 'github.com' || parsed.hostname.endsWith('.github.com')) &&
      /\/pull\/\d+/.test(parsed.pathname)
    );
  } catch {
    return false;
  }
}

function githubChecker(): EvidenceChecker | undefined {
  if (!checkGithubConfig().configured) return undefined;

  return async (refs: string[]) => {
    return refs.reduce((acc, url) => {
      if (!isGithubPrUrl(url)) return acc;

      const result = spawnSync('gh', ['pr', 'view', '--json', 'state,title', '--', url], {
        encoding: 'utf8',
        timeout: EVIDENCE_TIMEOUT_MS,
      });

      if (result.status !== 0) return acc;

      try {
        const parsed = JSON.parse(result.stdout) as { state: string; title: string };

        acc.set(url, {
          ref: url,
          done: parsed.state === 'MERGED' || parsed.state === 'CLOSED',
          summary: `PR ${parsed.state.toLowerCase()}: ${parsed.title}`,
        });
      } catch {
        // non-JSON output — skip this ref
      }

      return acc;
    }, new Map<string, EvidenceFinding>());
  };
}

export function defaultCheckers(): EvidenceCheckers {
  return { jira: jiraChecker(), github: githubChecker() };
}
