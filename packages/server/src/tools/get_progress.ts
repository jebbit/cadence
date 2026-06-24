import { z } from 'zod';
import { DateTime } from 'luxon';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { wrap, toolRegistrars, type ToolContext } from './registry.js';
import { ensureDay } from '../domain/days.js';
import { tasksForDay, type Task, type TaskSize } from '../domain/tasks.js';
import { todayInTz } from '../domain/time.js';
import { reconcileRollover } from '../domain/rollover.js';

const InputSchema = z.object({});

type Input = z.infer<typeof InputSchema>;

const SIZE_WEIGHT: Record<TaskSize, number> = { xs: 1, s: 2, m: 3, l: 5, xl: 8 };

function sizeWeight(size: string | null): number {
  if (!size) return 3;

  return SIZE_WEIGHT[size as TaskSize] ?? 3;
}

function paceNote(ctx: ToolContext, all: Task[], done: Task[]): string {
  if (all.length === 0) return 'no plan yet';

  const totalWeight = all.reduce((s, t) => s + sizeWeight(t.sizeEstimate), 0);
  const doneWeight = done.reduce((s, t) => s + sizeWeight(t.sizeActual ?? t.sizeEstimate), 0);
  const fraction = totalWeight === 0 ? 0 : doneWeight / totalWeight;
  const hour = DateTime.now().setZone(ctx.tz).hour;
  // Linear ramp: 0% expected at 8am, 100% by 6pm.
  const expected = Math.max(0, Math.min(1, (hour - 8) / 10));
  const delta = fraction - expected;

  if (delta >= 0.15) return 'ahead of pace';
  if (delta <= -0.2) return 'running behind';

  return 'on track';
}

export function handleGetProgress(ctx: ToolContext, _input: Input) {
  reconcileRollover(ctx);

  const date = todayInTz(ctx.tz);
  const day = ensureDay(ctx.userId, date);
  const all = tasksForDay(day.id);
  const done = all.filter((t) => t.status === 'done');
  const inProgress = all.filter((t) => t.status === 'in_progress');
  const planned = all.filter((t) => t.status === 'planned');

  return {
    day,
    done,
    in_progress: inProgress,
    planned,
    pace_note: paceNote(ctx, all, done),
  };
}

export const register = (server: McpServer, ctx: ToolContext): void => {
  server.registerTool(
    'cadence_get_progress',
    {
      description:
        "Returns today's tasks bucketed by status (done / in_progress / planned) plus a pace_note heuristic ('on track', 'running behind', etc.). Used by the /cadence-checkin slash command.",
      inputSchema: InputSchema,
    },
    async (input) => wrap(handleGetProgress(ctx, input)),
  );
};

toolRegistrars.push(register);
