import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { wrap, toolRegistrars, type ToolContext } from './registry.js';
import { readFixture } from './_fixtures.js';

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

export function handleGetGithubReviewRequests(): GithubItem[] {
  return readFixture<GithubItem[]>('external-github.json');
}

export const register = (server: McpServer, _ctx: ToolContext): void => {
  server.registerTool(
    'cadence_get_github_review_requests',
    {
      description:
        'Returns GitHub pull requests where the user has been requested as a reviewer. v1 returns realistic fixture data. Stretch goal: wire up gh CLI or GitHub API.',
      inputSchema: InputSchema,
    },
    async (_input: Input) => wrap(handleGetGithubReviewRequests()),
  );
};

toolRegistrars.push(register);
