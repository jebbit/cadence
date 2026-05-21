import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { wrap, toolRegistrars, type ToolContext } from './registry.js';
import { recordSignal } from '../domain/signals.js';
import { getTaskById } from '../domain/tasks.js';

/**
 * Records that an external item (email, calendar event, slack thread, etc.)
 * mentions or relates to a planned task. The agent is responsible for the
 * matching judgment — Cadence just persists the link as a `pattern_inference`
 * signal on the task. This lets the velocity/procrastination extractor see
 * "this task has been pinged in 3 emails" later without a new table.
 */

const InputSchema = z.object({
  task_id: z.string(),
  source: z.enum(['gmail', 'calendar', 'slack', 'github', 'jira', 'other']),
  ref: z.string().describe('Stable identifier — gmail thread id, calendar event id, slack permalink, PR url, JIRA key, etc.'),
  snippet: z.string().optional().describe('Short human-readable label the agent can echo back to the user.'),
  confidence: z.number().min(0).max(1).describe("Agent's own confidence that the item really mentions this task."),
});

type Input = z.infer<typeof InputSchema>;

export type CrossRefResult = {
  ok: boolean;
  task_id: string;
};

export function handleRecordCrossReference(_ctx: ToolContext, input: Input): CrossRefResult {
  const task = getTaskById(input.task_id);

  if (!task) throw new Error(`task not found: ${input.task_id}`);

  recordSignal(input.task_id, 'pattern_inference', {
    kind: 'cross_reference',
    source: input.source,
    ref: input.ref,
    snippet: input.snippet ?? null,
    confidence: input.confidence,
  });

  return { ok: true, task_id: input.task_id };
}

export const register = (server: McpServer, ctx: ToolContext): void => {
  server.registerTool(
    'cadence_record_cross_reference',
    {
      description:
        "Records that an external item (Gmail thread, calendar event, Slack thread, GitHub PR, Jira key) plausibly relates to a planned task. The agent does the matching judgment after pulling items from a Google/Slack/GitHub MCP and reviewing today's planned tasks. Stored as a `pattern_inference` task signal — no extra table.",
      inputSchema: InputSchema,
    },
    async (input) => wrap(handleRecordCrossReference(ctx, input)),
  );
};

toolRegistrars.push(register);
