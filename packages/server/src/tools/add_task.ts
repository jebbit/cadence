import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { wrap, toolRegistrars, type ToolContext } from './registry.js';
import { getDb } from '../db/client.js';
import { tasks } from '../db/schema.js';
import { ensureDay } from '../domain/days.js';
import { newId } from '../domain/ids.js';
import { recordSignal } from '../domain/signals.js';
import { getTaskById } from '../domain/tasks.js';
import { todayInTz } from '../domain/time.js';

const InputSchema = z.object({
  text: z.string(),
  source: z
    .enum(['user', 'jira', 'slack', 'github', 'agent-suggested'])
    .optional(),
  external_ref: z.string().optional(),
  size_estimate: z.enum(['xs', 's', 'm', 'l', 'xl']).optional(),
  category: z.string().optional(),
  energy_tag: z.enum(['morning', 'afternoon', 'whenever']).optional(),
  as_suggestion: z.boolean().optional(),
});

type Input = z.infer<typeof InputSchema>;

export function handleAddTask(ctx: ToolContext, input: Input) {
  const date = todayInTz(ctx.tz);
  const day = ensureDay(ctx.userId, date);
  const id = newId();

  getDb()
    .insert(tasks)
    .values({
      id,
      userId: ctx.userId,
      dayId: day.id,
      originDayId: day.id,
      source: input.source ?? 'user',
      externalRef: input.external_ref ?? null,
      text: input.text,
      sizeEstimate: input.size_estimate ?? null,
      category: input.category ?? null,
      energyTag: input.energy_tag ?? null,
      status: input.as_suggestion ? 'suggested' : 'planned',
    })
    .run();

  if (input.size_estimate) {
    recordSignal(id, 'estimate', { size: input.size_estimate });
  }

  return getTaskById(id);
}

export const register = (server: McpServer, ctx: ToolContext): void => {
  server.registerTool(
    'cadence_add_task',
    {
      description:
        "Adds a new task to today's plan. Pass as_suggestion=true to record it as a non-committal suggestion instead (accepted later via cadence_update_task status='planned'). ALWAYS infer and pass category (one of: code|review|comms|meeting|ops|planning|writing), size_estimate, and energy_tag from the task text and any external context — do not ask the user for them. Returns the created Task row.",
      inputSchema: InputSchema,
    },
    async (input) => wrap(handleAddTask(ctx, input)),
  );
};

toolRegistrars.push(register);
