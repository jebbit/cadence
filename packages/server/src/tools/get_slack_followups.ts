import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { wrap, toolRegistrars, type ToolContext } from './registry.js';
import { readFixture } from './_fixtures.js';

const InputSchema = z.object({});

type Input = z.infer<typeof InputSchema>;

export type SlackItem = {
  thread_url: string;
  channel: string;
  snippet: string;
  sender: string;
  age_hours: number;
};

export function handleGetSlackFollowups(): SlackItem[] {
  return readFixture<SlackItem[]>('external-slack.json');
}

export const register = (server: McpServer, _ctx: ToolContext): void => {
  server.registerTool(
    'cadence_get_slack_followups',
    {
      description:
        'Returns Slack threads that need a follow-up from the user. v1 returns realistic fixture data. Stretch goal: wire up real Slack API.',
      inputSchema: InputSchema,
    },
    async (_input: Input) => wrap(handleGetSlackFollowups()),
  );
};

toolRegistrars.push(register);
