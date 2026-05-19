import { z } from 'zod';
import { eq } from 'drizzle-orm';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { wrap, toolRegistrars, type ToolContext } from './registry.js';
import { getDb } from '../db/client.js';
import { tasks } from '../db/schema.js';
import { appendCarryReason, getTaskById } from '../domain/tasks.js';
import { todayInTz } from '../domain/time.js';

const InputSchema = z.object({
  task_id: z.string(),
  reason: z.string(),
});

type Input = z.infer<typeof InputSchema>;

export function handleDropTask(ctx: ToolContext, input: Input) {
  const existing = getTaskById(input.task_id);

  if (!existing) throw new Error(`task not found: ${input.task_id}`);

  const today = todayInTz(ctx.tz);
  const nextReasons = appendCarryReason(existing.carryReasons, {
    date: today,
    reason: `[dropped] ${input.reason}`,
  });

  getDb()
    .update(tasks)
    .set({ status: 'dropped', carryReasons: nextReasons })
    .where(eq(tasks.id, input.task_id))
    .run();

  return getTaskById(input.task_id);
}

export const register = (server: McpServer, ctx: ToolContext): void => {
  server.registerTool(
    'cadence_drop_task',
    {
      description: 'Marks a task as dropped (deliberately abandoned). Records the reason.',
      inputSchema: InputSchema,
    },
    async (input) => wrap(handleDropTask(ctx, input)),
  );
};

toolRegistrars.push(register);
