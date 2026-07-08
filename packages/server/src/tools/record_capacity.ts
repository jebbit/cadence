import { z } from 'zod';
import { eq } from 'drizzle-orm';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { wrap, toolRegistrars, type ToolContext } from './registry.js';
import { getDb } from '../db/client.js';
import { days } from '../db/schema.js';
import { ensureDay, getDayByDate } from '../domain/days.js';
import { todayInTz } from '../domain/time.js';

const InputSchema = z.object({
  date: z.string().optional(),
  meeting_hours: z.number().min(0).max(24),
  note: z.string().optional(),
});

type Input = z.infer<typeof InputSchema>;

export function handleRecordCapacity(ctx: ToolContext, input: Input) {
  const date = input.date ?? todayInTz(ctx.tz);
  const day = ensureDay(ctx.userId, date);

  getDb()
    .update(days)
    .set({ meetingHours: input.meeting_hours, capacityNote: input.note ?? null })
    .where(eq(days.id, day.id))
    .run();

  return getDayByDate(ctx.userId, date);
}

export const register = (server: McpServer, ctx: ToolContext): void => {
  server.registerTool(
    'cadence_record_capacity',
    {
      description:
        "Records the day's meeting load (hours) and an optional note on the day row, typically computed from a Calendar MCP. Defaults to today. Overwrites any previous value for that day.",
      inputSchema: InputSchema,
    },
    async (input) => wrap(handleRecordCapacity(ctx, input)),
  );
};

toolRegistrars.push(register);
