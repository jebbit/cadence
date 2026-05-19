import { z } from 'zod';
import { eq } from 'drizzle-orm';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { wrap, toolRegistrars, type ToolContext } from './registry.js';
import { getDb } from '../db/client.js';
import { userPatterns } from '../db/schema.js';
import { newId } from '../domain/ids.js';
import { nowIso } from '../domain/time.js';
import { toApiPattern, type ApiPattern } from './_patterns.js';

const InputSchema = z.object({
  pattern_key: z.string(),
  pattern_kind: z.enum(['velocity', 'estimate_bias', 'procrastination', 'energy']),
  observation: z.string(),
  confidence: z.number().min(0).max(1),
  sample_size: z.number().int().positive(),
  supersedes_id: z.string().optional(),
});

type Input = z.infer<typeof InputSchema>;

export function recordPatternRow(ctx: ToolContext, input: Input): ApiPattern {
  const id = newId();
  const now = nowIso();
  const db = getDb();

  db.insert(userPatterns)
    .values({
      id,
      userId: ctx.userId,
      patternKey: input.pattern_key,
      patternKind: input.pattern_kind,
      sampleSize: input.sample_size,
      observation: input.observation,
      confidence: input.confidence,
      computedAt: now,
    })
    .run();

  if (input.supersedes_id) {
    db.update(userPatterns)
      .set({ supersededAt: now })
      .where(eq(userPatterns.id, input.supersedes_id))
      .run();
  }

  const created = db.select().from(userPatterns).where(eq(userPatterns.id, id)).get();

  if (!created) throw new Error('failed to insert pattern');

  return toApiPattern(created);
}

export function handleRecordPattern(ctx: ToolContext, input: Input) {
  return recordPatternRow(ctx, input);
}

export const register = (server: McpServer, ctx: ToolContext): void => {
  server.registerTool(
    'cadence_record_pattern',
    {
      description:
        'Writes a new user pattern observation to the user_patterns table. The agent calls this after analyzing velocity data or at end_day. If supersedes_id is provided, the older pattern is marked superseded. Returns the created pattern.',
      inputSchema: InputSchema,
    },
    async (input) => wrap(handleRecordPattern(ctx, input)),
  );
};

toolRegistrars.push(register);
