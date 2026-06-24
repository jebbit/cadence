import { z } from 'zod';
import { eq } from 'drizzle-orm';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { wrap, toolRegistrars, type ToolContext } from './registry.js';
import { getDb } from '../db/client.js';
import { days } from '../db/schema.js';
import { getDayByDate } from '../domain/days.js';
import { parseISODate } from '../domain/time.js';

const InputSchema = z.object({
  date: z.string(),
  notes: z.string(),
});

type Input = z.infer<typeof InputSchema>;

export type SetReflectionResult = { ok: boolean; date: string };

export function handleSetReflection(ctx: ToolContext, input: Input): SetReflectionResult {
  const date = parseISODate(input.date);
  const day = getDayByDate(ctx.userId, date);

  if (!day) throw new Error(`no day record for ${date}`);

  getDb().update(days).set({ reflectionNotes: input.notes }).where(eq(days.id, day.id)).run();

  return { ok: true, date };
}

export const register = (server: McpServer, ctx: ToolContext): void => {
  server.registerTool(
    'cadence_set_reflection',
    {
      description:
        'Sets the free-text reflection notes for a day by date (YYYY-MM-DD). Used after lazy rollover auto-closes a day overnight, so the user can still add a reflection on the next session. Throws if no day record exists for that date.',
      inputSchema: InputSchema,
    },
    async (input) => wrap(handleSetReflection(ctx, input)),
  );
};

toolRegistrars.push(register);
