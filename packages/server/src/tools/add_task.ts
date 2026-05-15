import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { wrap, toolRegistrars, type ToolContext } from './registry.js';

const InputSchema = z.object({
  text: z.string(),
  source: z
    .enum(['user', 'jira', 'slack', 'github', 'agent-suggested'])
    .optional(),
  external_ref: z.string().optional(),
  size_estimate: z.enum(['xs', 's', 'm', 'l', 'xl']).optional(),
  category: z.string().optional(),
  energy_tag: z.enum(['morning', 'afternoon', 'whenever']).optional(),
});

type Input = z.infer<typeof InputSchema>;

export function handleAddTask(_ctx: ToolContext, _input: Input) {
  // TODO(builder): implement against the spec at
  //   docs/superpowers/specs/2026-05-14-cadence-daily-planner-design.md §3.3
  // - ensureDay() for today, use its id as day_id and origin_day_id
  // - newId() for the task id
  // - source defaults to 'user' if omitted
  // - Insert into tasks table; return the created Task row
  // - Optionally emit an 'estimate' signal via recordSignal() if size_estimate is provided
  throw new Error('not implemented: cadence_add_task');
}

export const register = (server: McpServer, ctx: ToolContext): void => {
  server.registerTool(
    'cadence_add_task',
    {
      description:
        "Adds a new task to today's plan. Returns the created Task row.",
      inputSchema: InputSchema,
    },
    async (input) => wrap(handleAddTask(ctx, input)),
  );
};

toolRegistrars.push(register);
