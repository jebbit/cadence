import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { wrap, toolRegistrars, type ToolContext } from './registry.js';

const InputSchema = z.object({
  task_id: z.string(),
  text: z.string().optional(),
  size_estimate: z.enum(['xs', 's', 'm', 'l', 'xl']).optional(),
  category: z.string().optional(),
  energy_tag: z.enum(['morning', 'afternoon', 'whenever']).optional(),
});

type Input = z.infer<typeof InputSchema>;

export function handleUpdateTask(_ctx: ToolContext, _input: Input) {
  // TODO(builder): implement against the spec at
  //   docs/superpowers/specs/2026-05-14-cadence-daily-planner-design.md §3.3
  // - Fetch task by task_id; throw if not found
  // - Apply only the fields that are present in input (partial update)
  // - Return the updated Task row
  throw new Error('not implemented: cadence_update_task');
}

export const register = (server: McpServer, ctx: ToolContext): void => {
  server.registerTool(
    'cadence_update_task',
    {
      description:
        'Updates mutable fields on a task (text, size estimate, category, energy tag). All fields are optional — only provided fields are changed.',
      inputSchema: InputSchema,
    },
    async (input) => wrap(handleUpdateTask(ctx, input)),
  );
};

toolRegistrars.push(register);
