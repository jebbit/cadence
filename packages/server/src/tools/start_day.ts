import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { wrap, toolRegistrars, type ToolContext } from './registry.js';

const InputSchema = z.object({
  date: z.string().optional(),
});

type Input = z.infer<typeof InputSchema>;

export function handleStartDay(_ctx: ToolContext, _input: Input) {
  // TODO(builder): implement against the spec at
  //   docs/superpowers/specs/2026-05-14-cadence-daily-planner-design.md §3.1
  // Key behaviors:
  // - idempotent per local day (§3.8): if day already started, return the same payload
  // - ensureDay() to create/fetch the day row; set started_at on first call
  // - carried_over: tasks with status='planned' from prior days where carry_count>0
  //   AND carry_reasons has an entry in the last 2 days (§3.2)
  // - forgotten_check_offs: status='planned' from prior day with carry_count=0 OR
  //   origin_day_id older than N days with no recent carry reason (§3.2)
  //   suppressed for 6 hours after last surfacing (§3.8, uses forgotten_suppression table)
  // - external_suggestions: call get_jira_assigned + get_slack_followups +
  //   get_github_review_requests stubs; don't commit to tasks table yet
  // - user_patterns: top 5 active patterns from user_patterns table
  // - yesterday_summary: human-readable string from prior day's completions
  throw new Error('not implemented: cadence_start_day');
}

export const register = (server: McpServer, ctx: ToolContext): void => {
  server.registerTool(
    'cadence_start_day',
    {
      description:
        'Starts (or idempotently re-fetches) the day for the given date. Returns carried-over tasks, forgotten check-offs, external suggestions, top patterns, and a yesterday summary so the agent can propose a plan.',
      inputSchema: InputSchema,
    },
    async (input) => wrap(handleStartDay(ctx, input)),
  );
};

toolRegistrars.push(register);
