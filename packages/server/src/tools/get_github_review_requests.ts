import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { wrap, toolRegistrars, type ToolContext } from './registry.js';

const InputSchema = z.object({});

type Input = z.infer<typeof InputSchema>;

export function handleGetGithubReviewRequests() {
  // TODO(builder): implement against the spec at
  //   docs/superpowers/specs/2026-05-14-cadence-daily-planner-design.md §3.5
  // v1: Read and return fixtures/external-github.json
  //     Shape: [{ repo: string, pr_number: number, title: string, author: string, age_hours: number, url: string }, ...]
  // Stretch (easiest real integration — no OAuth): use `gh pr list --json`
  //     via the GitHub CLI (gh is widely installed, uses existing auth)
  throw new Error('not implemented: cadence_get_github_review_requests');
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
