import { z } from 'zod';
import { and, desc, eq, gte, isNull, type SQL } from 'drizzle-orm';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { wrap, toolRegistrars, type ToolContext } from './registry.js';
import { getDb } from '../db/client.js';
import { userPatterns } from '../db/schema.js';
import { toApiPattern, type ApiPattern } from './_patterns.js';

const InputSchema = z.object({
  kind: z.enum(['velocity', 'estimate_bias', 'procrastination', 'energy']).optional(),
  min_confidence: z.number().min(0).max(1).optional(),
  limit: z.number().int().positive().optional(),
});

type Input = z.infer<typeof InputSchema>;

export function queryActivePatterns(ctx: ToolContext, input: Input): ApiPattern[] {
  const filters: SQL[] = [eq(userPatterns.userId, ctx.userId), isNull(userPatterns.supersededAt)];

  if (input.kind) filters.push(eq(userPatterns.patternKind, input.kind));
  if (input.min_confidence !== undefined) {
    filters.push(gte(userPatterns.confidence, input.min_confidence));
  }

  let q = getDb()
    .select()
    .from(userPatterns)
    .where(and(...filters))
    .orderBy(desc(userPatterns.confidence), desc(userPatterns.computedAt));

  const rows = input.limit ? q.limit(input.limit).all() : q.all();

  return rows.map(toApiPattern);
}

export function handleGetPatterns(ctx: ToolContext, input: Input) {
  return queryActivePatterns(ctx, input);
}

export const register = (server: McpServer, ctx: ToolContext): void => {
  server.registerTool(
    'cadence_get_patterns',
    {
      description:
        'Returns currently active (not superseded) user patterns, optionally filtered by kind and minimum confidence. Used by the agent when planning, analyzing velocity, or giving advice.',
      inputSchema: InputSchema,
    },
    async (input) => wrap(handleGetPatterns(ctx, input)),
  );
};

toolRegistrars.push(register);
