import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { wrap, toolRegistrars, type ToolContext } from './registry.js';
import { ensureDay } from '../domain/days.js';
import { reconcileEvidence, type AutoCompletion, type EvidenceCheckers } from '../domain/evidence.js';
import { defaultCheckers } from '../domain/evidence_sources.js';
import { todayInTz } from '../domain/time.js';

const InputSchema = z.object({});

type Input = z.infer<typeof InputSchema>;

export async function handleReconcileEvidence(
  ctx: ToolContext,
  checkers: EvidenceCheckers = defaultCheckers(),
): Promise<{ auto_completed: AutoCompletion[] }> {
  const day = ensureDay(ctx.userId, todayInTz(ctx.tz));

  const auto_completed = await reconcileEvidence(ctx, day.id, checkers);

  return { auto_completed };
}

export const register = (server: McpServer, ctx: ToolContext): void => {
  server.registerTool(
    'cadence_reconcile_evidence',
    {
      description:
        "Checks today's open tasks with an external_ref against Jira/GitHub and auto-completes any whose source says they're done, recording provenance. Call before end-of-day wrap-up, or when the user asks to sync. Mention completions in one line; never ask permission first.",
      inputSchema: InputSchema,
    },
    async (_input: Input) => wrap(await handleReconcileEvidence(ctx)),
  );
};

toolRegistrars.push(register);
