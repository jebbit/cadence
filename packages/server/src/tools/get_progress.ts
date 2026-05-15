import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { wrap, toolRegistrars, type ToolContext } from './registry.js';

const InputSchema = z.object({});

type Input = z.infer<typeof InputSchema>;

export function handleGetProgress(_ctx: ToolContext, _input: Input) {
  // TODO(builder): implement against the spec at
  //   docs/superpowers/specs/2026-05-14-cadence-daily-planner-design.md §3.4
  // - Get today's day row; if none exists return sensible empty state
  // - done: tasks with status='done'
  // - in_progress: tasks with status='in_progress'
  // - planned: tasks with status='planned'
  // - pace_note: server-side heuristic string — e.g. "on track" / "running behind"
  //   Heuristic formula is the builder's call (§6); consider size-weighted
  //   completion fraction vs. time of day
  throw new Error('not implemented: cadence_get_progress');
}

export const register = (server: McpServer, ctx: ToolContext): void => {
  server.registerTool(
    'cadence_get_progress',
    {
      description:
        "Returns today's tasks bucketed by status (done / in_progress / planned) plus a pace_note heuristic ('on track', 'running behind', etc.). Used by the /checkin slash command.",
      inputSchema: InputSchema,
    },
    async (input) => wrap(handleGetProgress(ctx, input)),
  );
};

toolRegistrars.push(register);
