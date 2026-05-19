import { z } from 'zod';
import { eq } from 'drizzle-orm';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { wrap, toolRegistrars, type ToolContext } from './registry.js';
import { getDb } from '../db/client.js';
import { tasks } from '../db/schema.js';
import { recordSignal } from '../domain/signals.js';
import { getTaskById } from '../domain/tasks.js';
import { nowIso } from '../domain/time.js';

const InputSchema = z.object({
  task_id: z.string(),
  size_actual: z.enum(['xs', 's', 'm', 'l', 'xl']).optional(),
  note: z.string().optional(),
});

type Input = z.infer<typeof InputSchema>;

export function handleCheckOff(_ctx: ToolContext, input: Input) {
  const existing = getTaskById(input.task_id);

  if (!existing) throw new Error(`task not found: ${input.task_id}`);

  const now = nowIso();
  const sizeActual = input.size_actual ?? existing.sizeActual;

  getDb()
    .update(tasks)
    .set({ status: 'done', doneAt: now, sizeActual })
    .where(eq(tasks.id, input.task_id))
    .run();

  recordSignal(input.task_id, 'completion', {
    size_actual: sizeActual ?? null,
    on_time: true,
    retroactive: false,
    note: input.note ?? null,
  });

  return getTaskById(input.task_id);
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
