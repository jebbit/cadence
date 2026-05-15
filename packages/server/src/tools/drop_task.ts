import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { wrap, toolRegistrars, type ToolContext } from './registry.js';

const InputSchema = z.object({
  task_id: z.string(),
  reason: z.string(),
});

type Input = z.infer<typeof InputSchema>;

export function handleDropTask(_ctx: ToolContext, _input: Input) {
  // TODO(builder): implement against the spec at
  //   docs/superpowers/specs/2026-05-14-cadence-daily-planner-design.md §3.3
  // - Fetch task by task_id; throw if not found
  // - Set status='dropped'
  // - Store reason (consider adding to carry_reasons or a separate field)
  // - Return the updated Task row
  throw new Error('not implemented: cadence_drop_task');
}

export const register = (server: McpServer, ctx: ToolContext): void => {
  server.registerTool(
    'cadence_drop_task',
    {
      description:
        'Marks a task as dropped (deliberately abandoned). Records the reason.',
      inputSchema: InputSchema,
    },
    async (input) => wrap(handleDropTask(ctx, input)),
  );
};

toolRegistrars.push(register);
