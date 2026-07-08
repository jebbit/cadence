import { z } from 'zod';
import { eq } from 'drizzle-orm';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { wrap, toolRegistrars, type ToolContext } from './registry.js';
import { getDb } from '../db/client.js';
import { tasks } from '../db/schema.js';
import { getTaskById } from '../domain/tasks.js';

const InputSchema = z.object({
  task_id: z.string(),
  text: z.string().optional(),
  size_estimate: z.enum(['xs', 's', 'm', 'l', 'xl']).optional(),
  category: z.string().optional(),
  energy_tag: z.enum(['morning', 'afternoon', 'whenever']).optional(),
  status: z.enum(['planned', 'in_progress']).optional(),
});

type Input = z.infer<typeof InputSchema>;

export function handleUpdateTask(_ctx: ToolContext, input: Input) {
  const existing = getTaskById(input.task_id);

  if (!existing) throw new Error(`task not found: ${input.task_id}`);

  const patch: Record<string, unknown> = {};

  if (input.text !== undefined) patch.text = input.text;
  if (input.size_estimate !== undefined) patch.sizeEstimate = input.size_estimate;
  if (input.category !== undefined) patch.category = input.category;
  if (input.energy_tag !== undefined) patch.energyTag = input.energy_tag;

  if (input.status !== undefined) {
    patch.status = input.status;

    if (existing.status === 'done') patch.doneAt = null;
  }

  if (Object.keys(patch).length > 0) {
    getDb().update(tasks).set(patch).where(eq(tasks.id, input.task_id)).run();
  }

  return getTaskById(input.task_id);
}

export const register = (server: McpServer, ctx: ToolContext): void => {
  server.registerTool(
    'cadence_update_task',
    {
      description:
        'Updates mutable fields on a task (text, size estimate, category, energy tag, status). status accepts planned|in_progress — use it to accept a suggested task into the plan or to reopen a task that was completed by mistake (clears done_at). Completions must go through cadence_check_off. When accepting a suggestion, also fill in any missing category/size_estimate/energy_tag by inference.',
      inputSchema: InputSchema,
    },
    async (input) => wrap(handleUpdateTask(ctx, input)),
  );
};

toolRegistrars.push(register);
