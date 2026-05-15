import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { wrap, toolRegistrars, type ToolContext } from './registry.js';

const InputSchema = z.object({
  task_id: z.string(),
  size_actual: z.enum(['xs', 's', 'm', 'l', 'xl']).optional(),
  completed_on: z.string().optional(), // YYYY-MM-DD; best-effort backdate
});

type Input = z.infer<typeof InputSchema>;

export function handleConfirmCompleted(_ctx: ToolContext, _input: Input) {
  // TODO(builder): implement against the spec at
  //   docs/superpowers/specs/2026-05-14-cadence-daily-planner-design.md §3.3
  // - Fetch task by task_id; throw if not found
  // - Set status='done', done_at=completed_on (if provided) or null
  // - Set size_actual if provided
  // - Emit a 'completion' signal with { size_actual, on_time: false, retroactive: true }
  //   (retroactive: true tells the pattern extractor not to use this for timing inferences)
  // - Return the updated Task row
  throw new Error('not implemented: cadence_confirm_completed');
}

export const register = (server: McpServer, ctx: ToolContext): void => {
  server.registerTool(
    'cadence_confirm_completed',
    {
      description:
        "Retroactively marks a task as done — used when the agent surfaces a forgotten check-off and the user says they already finished it. Sets retroactive=true on the completion signal so the pattern extractor doesn't misuse timing data.",
      inputSchema: InputSchema,
    },
    async (input) => wrap(handleConfirmCompleted(ctx, input)),
  );
};

toolRegistrars.push(register);
