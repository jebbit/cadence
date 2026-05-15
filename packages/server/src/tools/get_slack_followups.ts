import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { wrap, toolRegistrars, type ToolContext } from './registry.js';

const InputSchema = z.object({});

type Input = z.infer<typeof InputSchema>;

export function handleGetSlackFollowups() {
  // TODO(builder): implement against the spec at
  //   docs/superpowers/specs/2026-05-14-cadence-daily-planner-design.md §3.5
  // v1: Read and return fixtures/external-slack.json
  //     Shape: [{ thread_url: string, channel: string, snippet: string, sender: string, age_hours: number }, ...]
  // Stretch: swap for a real Slack API call using conversations.history /
  //     search.messages to find threads where the user was mentioned or replied
  throw new Error('not implemented: cadence_get_slack_followups');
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
