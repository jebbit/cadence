import { z } from 'zod';
import { eq } from 'drizzle-orm';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { wrap, toolRegistrars, type ToolContext } from './registry.js';
import { getDb } from '../db/client.js';
import { tasks } from '../db/schema.js';
import { recordSignal } from '../domain/signals.js';
import { getTaskById } from '../domain/tasks.js';
import { parseISODate } from '../domain/time.js';

const InputSchema = z.object({
  task_id: z.string(),
  size_actual: z.enum(['xs', 's', 'm', 'l', 'xl']).optional(),
  completed_on: z.string().optional(),
});

type Input = z.infer<typeof InputSchema>;

export function handleConfirmCompleted(_ctx: ToolContext, input: Input) {
  const existing = getTaskById(input.task_id);

  if (!existing) throw new Error(`task not found: ${input.task_id}`);

  const doneAt = input.completed_on ? parseISODate(input.completed_on) : null;
  const sizeActual = input.size_actual ?? existing.sizeActual;

  getDb()
    .update(tasks)
    .set({ status: 'done', doneAt, sizeActual })
    .where(eq(tasks.id, input.task_id))
    .run();

  recordSignal(input.task_id, 'completion', {
    size_actual: sizeActual ?? null,
    on_time: false,
    retroactive: true,
    completed_on: doneAt,
  });

  return getTaskById(input.task_id);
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
