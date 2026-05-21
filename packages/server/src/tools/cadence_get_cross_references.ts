import { z } from 'zod';
import { and, eq, gte, inArray } from 'drizzle-orm';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { wrap, toolRegistrars, type ToolContext } from './registry.js';
import { getDb } from '../db/client.js';
import { taskSignals, tasks } from '../db/schema.js';
import { daysAgo, todayInTz } from '../domain/time.js';

const InputSchema = z.object({
  task_id: z.string().optional().describe('Limit to a single task.'),
  window_days: z.number().int().positive().optional().describe('Only signals recorded within this many days. Default 7.'),
});

type Input = z.infer<typeof InputSchema>;

export type CrossReferenceEntry = {
  task_id: string;
  source: string;
  ref: string;
  snippet: string | null;
  confidence: number;
  recorded_at: string;
};

export function handleGetCrossReferences(ctx: ToolContext, input: Input): CrossReferenceEntry[] {
  const window = input.window_days ?? 7;
  const cutoff = daysAgo(todayInTz(ctx.tz), window);
  const db = getDb();

  // Limit by user — pull this user's task ids first so we don't leak across users.
  const userTaskIds = db
    .select({ id: tasks.id })
    .from(tasks)
    .where(eq(tasks.userId, ctx.userId))
    .all()
    .map((r) => r.id);

  if (userTaskIds.length === 0) return [];

  const conditions = [
    inArray(taskSignals.taskId, userTaskIds),
    eq(taskSignals.kind, 'pattern_inference'),
    gte(taskSignals.recordedAt, cutoff),
  ];

  if (input.task_id) {
    conditions.push(eq(taskSignals.taskId, input.task_id));
  }

  const rows = db
    .select()
    .from(taskSignals)
    .where(and(...conditions))
    .all();

  return rows.flatMap((row): CrossReferenceEntry[] => {
    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(row.value) as Record<string, unknown>;
    } catch {
      return [];
    }

    if (parsed.kind !== 'cross_reference') return [];

    return [{
      task_id: row.taskId,
      source: String(parsed.source ?? 'other'),
      ref: String(parsed.ref ?? ''),
      snippet: typeof parsed.snippet === 'string' ? parsed.snippet : null,
      confidence: typeof parsed.confidence === 'number' ? parsed.confidence : 0,
      recorded_at: row.recordedAt,
    }];
  });
}

export const register = (server: McpServer, ctx: ToolContext): void => {
  server.registerTool(
    'cadence_get_cross_references',
    {
      description:
        'Returns recorded cross-references (external items the agent linked to planned tasks). Defaults to the last 7 days. Pass task_id to scope to one task.',
      inputSchema: InputSchema,
    },
    async (input) => wrap(handleGetCrossReferences(ctx, input)),
  );
};

toolRegistrars.push(register);
