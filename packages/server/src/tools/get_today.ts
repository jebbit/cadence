import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { wrap, toolRegistrars, type ToolContext } from './registry.js';
import { ensureDay } from '../domain/days.js';
import { tasksForDay } from '../domain/tasks.js';
import { todayInTz } from '../domain/time.js';
import { reconcileRollover } from '../domain/rollover.js';
import { getNudgeLevel } from '../user_config.js';

const InputSchema = z.object({});

type Input = z.infer<typeof InputSchema>;

export function handleGetToday(ctx: ToolContext, _input: Input) {
  reconcileRollover(ctx);

  const date = todayInTz(ctx.tz);
  const day = ensureDay(ctx.userId, date);
  const tasks = tasksForDay(day.id);

  return { day, tasks, preferences: { nudge_level: getNudgeLevel() } };
}

export const register = (server: McpServer, ctx: ToolContext): void => {
  server.registerTool(
    'cadence_get_today',
    {
      description: "Returns today's day record and all tasks belonging to it.",
      inputSchema: InputSchema,
    },
    async (input) => wrap(handleGetToday(ctx, input)),
  );
};

toolRegistrars.push(register);
