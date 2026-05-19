import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { wrap, toolRegistrars, type ToolContext } from './registry.js';
import { readFixture } from './_fixtures.js';

const InputSchema = z.object({});

type Input = z.infer<typeof InputSchema>;

export type JiraItem = {
  key: string;
  title: string;
  priority: string;
  status: string;
};

export function handleGetJiraAssigned(): JiraItem[] {
  return readFixture<JiraItem[]>('external-jira.json');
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
