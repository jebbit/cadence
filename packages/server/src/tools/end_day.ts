import { z } from 'zod';
import { eq } from 'drizzle-orm';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { wrap, toolRegistrars, type ToolContext } from './registry.js';
import { getDb } from '../db/client.js';
import { days } from '../db/schema.js';
import { ensureDay } from '../domain/days.js';
import { tasksForDay, type Task } from '../domain/tasks.js';
import { nowIso, todayInTz } from '../domain/time.js';
import { extractPatterns } from '../patterns/extract.js';
import { recordPatternRow } from './record_pattern.js';
import { queryActivePatterns } from './get_patterns.js';
import { type ApiPattern } from './_patterns.js';

const InputSchema = z.object({
  notes: z.string().optional(),
});

type Input = z.infer<typeof InputSchema>;

export type EndDayResult = {
  date: string;
  completed: Task[];
  incomplete: Task[];
  new_patterns_recorded: ApiPattern[];
};

export function closeDay(
  ctx: ToolContext,
  dayId: string,
  notes: string | null = null,
): { completed: Task[]; incomplete: Task[]; new_patterns_recorded: ApiPattern[] } {
  const db = getDb();

  db.update(days)
    .set({ endedAt: nowIso(), reflectionNotes: notes })
    .where(eq(days.id, dayId))
    .run();

  const todays = tasksForDay(dayId);
  const completed = todays.filter((t) => t.status === 'done');
  const incomplete = todays.filter((t) => t.status === 'planned' || t.status === 'in_progress');

  const existingPatterns = queryActivePatterns(ctx, {});
  const newPatterns = extractPatterns({ userId: ctx.userId, tz: ctx.tz, dayId, existingPatterns });
  const recorded = newPatterns.map((p) => recordPatternRow(ctx, p));

  return { completed, incomplete, new_patterns_recorded: recorded };
}

export function handleEndDay(ctx: ToolContext, input: Input): EndDayResult {
  const today = todayInTz(ctx.tz);
  const day = ensureDay(ctx.userId, today);

  const { completed, incomplete, new_patterns_recorded } = closeDay(ctx, day.id, input.notes ?? null);

  return { date: today, completed, incomplete, new_patterns_recorded };
}

export const register = (server: McpServer, ctx: ToolContext): void => {
  server.registerTool(
    'cadence_end_day',
    {
      description:
        "Closes today's day record, stores reflection notes, and runs the pattern extractor to produce new user_patterns from today's signals.",
      inputSchema: InputSchema,
    },
    async (input) => wrap(handleEndDay(ctx, input)),
  );
};

toolRegistrars.push(register);
