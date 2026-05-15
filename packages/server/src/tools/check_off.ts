import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { wrap, toolRegistrars, type ToolContext } from './registry.js';

const InputSchema = z.object({
  task_id: z.string(),
  size_actual: z.enum(['xs', 's', 'm', 'l', 'xl']).optional(),
  note: z.string().optional(),
});

type Input = z.infer<typeof InputSchema>;

export function handleCheckOff(_ctx: ToolContext, _input: Input) {
  // TODO(builder): implement against the spec at
  //   docs/superpowers/specs/2026-05-14-cadence-daily-planner-design.md §3.3
  // - Fetch task by task_id; throw if not found
  // - Set status='done', done_at=nowIso(), size_actual if provided
  // - Emit a 'completion' signal via recordSignal() with { size_actual, on_time: true, retroactive: false }
  // - Return the updated Task row
  throw new Error('not implemented: cadence_check_off');
}

export const register = (server: McpServer, ctx: ToolContext): void => {
  server.registerTool(
    'cadence_check_off',
    {
      description:
        'Marks a task as done. Accepts an optional actual size and note. Emits a completion signal.',
      inputSchema: InputSchema,
    },
    async (input) => wrap(handleCheckOff(ctx, input)),
  );
};

toolRegistrars.push(register);
