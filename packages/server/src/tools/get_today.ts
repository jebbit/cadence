import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { wrap, toolRegistrars, type ToolContext } from './registry.js';

const InputSchema = z.object({});

type Input = z.infer<typeof InputSchema>;

export function handleGetToday(_ctx: ToolContext, _input: Input) {
  // TODO(builder): implement against the spec at
  //   docs/superpowers/specs/2026-05-14-cadence-daily-planner-design.md §3.4
  // Query the days table for today's date (use todayInTz from domain/time.ts),
  // then query tasks for that day. Return { day, tasks }.
  throw new Error('not implemented: cadence_get_today');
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
