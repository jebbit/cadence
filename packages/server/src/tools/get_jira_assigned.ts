import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { wrap, toolRegistrars, type ToolContext } from './registry.js';

const InputSchema = z.object({});

type Input = z.infer<typeof InputSchema>;

export function handleGetJiraAssigned() {
  // TODO(builder): implement against the spec at
  //   docs/superpowers/specs/2026-05-14-cadence-daily-planner-design.md §3.5
  // v1: Read and return fixtures/external-jira.json
  //     Shape: [{ key: string, title: string, priority: string, status: string }, ...]
  // Stretch: swap the fixture read for a real Jira API call using the
  //     Jira REST API v3 (GET /rest/api/3/search with assignee=currentUser())
  throw new Error('not implemented: cadence_get_jira_assigned');
}

export const register = (server: McpServer, _ctx: ToolContext): void => {
  server.registerTool(
    'cadence_get_jira_assigned',
    {
      description:
        'Returns Jira issues currently assigned to the user. v1 returns realistic fixture data. Stretch goal: wire up real Jira API.',
      inputSchema: InputSchema,
    },
    async (_input: Input) => wrap(handleGetJiraAssigned()),
  );
};

toolRegistrars.push(register);
