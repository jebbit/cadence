import { z } from 'zod';
import { spawnSync } from 'node:child_process';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { wrap, toolRegistrars, type ToolContext } from './registry.js';
import { configured, unconfigured, type ExternalSourceResult } from './_external.js';
import type { ConfigSource } from '../user_config.js';

const InputSchema = z.object({});

type Input = z.infer<typeof InputSchema>;

export type GithubItem = {
  repo: string;
  pr_number: number;
  title: string;
  author: string;
  age_hours: number;
  url: string;
};

type GhSearchRow = {
  repository: { nameWithOwner: string };
  number: number;
  title: string;
  author: { login: string };
  createdAt: string;
  url: string;
};

const GH_HINT_INSTALL = 'Install the GitHub CLI: https://cli.github.com';
const GH_HINT_AUTH = 'Authenticate with: gh auth login';

export function checkGithubConfig(): {
  configured: boolean;
  missing: string[];
  source: ConfigSource;
} {
  // Escape hatch for tests — also useful if a user wants to suppress gh
  // shelling out without uninstalling it.
  if (process.env.CADENCE_DISABLE_GH === '1') {
    return { configured: false, missing: [GH_HINT_INSTALL], source: 'none' };
  }

  const which = spawnSync('which', ['gh']);
  if (which.status !== 0) {
    return { configured: false, missing: [GH_HINT_INSTALL], source: 'none' };
  }

  const auth = spawnSync('gh', ['auth', 'status'], { stdio: 'ignore' });
  if (auth.status !== 0) {
    return { configured: false, missing: [GH_HINT_AUTH], source: 'none' };
  }

  // GitHub credentials live outside Cadence (in `gh`'s own state) — we treat
  // the presence of an authed `gh` as the "env-equivalent" source.
  return { configured: true, missing: [], source: 'env' };
}

export function handleGetGithubReviewRequests(): ExternalSourceResult<GithubItem> {
  const check = checkGithubConfig();
  if (!check.configured) return unconfigured(check.missing);

  const result = spawnSync(
    'gh',
    [
      'search', 'prs',
      '--review-requested', '@me',
      '--state', 'open',
      '--json', 'repository,number,title,author,createdAt,url',
      '--limit', '20',
    ],
    { encoding: 'utf8' },
  );

  if (result.status !== 0) {
    return unconfigured([`gh search failed: ${result.stderr?.trim() || 'unknown error'}`]);
  }

  let rows: GhSearchRow[];
  try {
    rows = JSON.parse(result.stdout) as GhSearchRow[];
  } catch {
    return unconfigured(['gh returned non-JSON output']);
  }

  const now = Date.now();
  const items: GithubItem[] = rows.map((r) => ({
    repo: r.repository.nameWithOwner,
    pr_number: r.number,
    title: r.title,
    author: r.author.login,
    age_hours: (now - new Date(r.createdAt).getTime()) / 3_600_000,
    url: r.url,
  }));

  return configured(items);
}

export const register = (server: McpServer, _ctx: ToolContext): void => {
  server.registerTool(
    'cadence_get_github_review_requests',
    {
      description:
        'Returns GitHub pull requests where the user has been requested as a reviewer, via the `gh` CLI. Returns { configured, missing, items } so the agent can surface setup hints when gh is missing or unauthed.',
      inputSchema: InputSchema,
    },
    async (_input: Input) => wrap(handleGetGithubReviewRequests()),
  );
};

toolRegistrars.push(register);
