import { z } from 'zod';
import { and, eq, gte, inArray } from 'drizzle-orm';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { wrap, toolRegistrars, type ToolContext } from './registry.js';
import { getDb } from '../db/client.js';
import { days, tasks } from '../db/schema.js';
import { daysAgo, todayInTz } from '../domain/time.js';
import { queryActivePatterns } from './get_patterns.js';

const InputSchema = z.object({
  window_days: z.number().optional(),
  group_by: z.enum(['category', 'source', 'size']).nullable().optional(),
});

type Input = z.infer<typeof InputSchema>;

type Totals = { planned: number; done: number; carried: number; dropped: number };

function emptyTotals(): Totals {
  return { planned: 0, done: 0, carried: 0, dropped: 0 };
}

function statusBucket(status: string): keyof Totals | null {
  if (status === 'planned' || status === 'in_progress') return 'planned';
  if (status === 'done') return 'done';
  if (status === 'carried') return 'carried';
  if (status === 'dropped') return 'dropped';

  return null;
}

function tally(rows: { status: string }[]): Totals {
  return rows.reduce<Totals>((acc, t) => {
    const bucket = statusBucket(t.status);
    if (bucket) acc[bucket] += 1;

    return acc;
  }, emptyTotals());
}

function groupKey(t: typeof tasks.$inferSelect, by: 'category' | 'source' | 'size'): string {
  if (by === 'category') return t.category ?? '(uncategorized)';
  if (by === 'source') return t.source;

  return t.sizeEstimate ?? '(no estimate)';
}

export function handleGetVelocity(ctx: ToolContext, input: Input) {
  const window = input.window_days ?? 14;
  const today = todayInTz(ctx.tz);
  const since = daysAgo(today, window - 1);
  const db = getDb();

  const dayIds = db
    .select({ id: days.id })
    .from(days)
    .where(and(eq(days.userId, ctx.userId), gte(days.date, since)))
    .all()
    .map((d) => d.id);

  const taskRows =
    dayIds.length === 0
      ? []
      : db
          .select()
          .from(tasks)
          .where(and(eq(tasks.userId, ctx.userId), inArray(tasks.originDayId, dayIds)))
          .all();

  const totals = tally(taskRows);

  const byGroup = input.group_by
    ? taskRows.reduce<Record<string, Totals>>((acc, t) => {
        const key = groupKey(t, input.group_by!);
        const bucket = (acc[key] ??= emptyTotals());
        const slot = statusBucket(t.status);
        if (slot) bucket[slot] += 1;

        return acc;
      }, {})
    : undefined;

  const patterns = queryActivePatterns(ctx, {});

  return { totals, by_group: byGroup, patterns };
}

export const register = (server: McpServer, ctx: ToolContext): void => {
  server.registerTool(
    'cadence_get_velocity',
    {
      description:
        'Returns task completion totals over a rolling window (default 14 days), optionally broken down by category, source, or size. Also returns currently-valid user patterns for the agent to cite.',
      inputSchema: InputSchema,
    },
    async (input) => wrap(handleGetVelocity(ctx, input)),
  );
};

toolRegistrars.push(register);
