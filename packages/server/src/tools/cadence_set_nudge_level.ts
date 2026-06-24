import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { wrap, toolRegistrars, type ToolContext } from './registry.js';
import { setNudgeLevel, type NudgeLevel } from '../user_config.js';

const InputSchema = z.object({
  level: z.enum(['off', 'low', 'medium', 'high']),
});

type Input = z.infer<typeof InputSchema>;

export type SetNudgeLevelResult = { ok: boolean; level: NudgeLevel };

export function handleSetNudgeLevel(_ctx: ToolContext, input: Input): SetNudgeLevelResult {
  setNudgeLevel(input.level);

  return { ok: true, level: input.level };
}

export const register = (server: McpServer, ctx: ToolContext): void => {
  server.registerTool(
    'cadence_set_nudge_level',
    {
      description:
        "Sets the proactivity level for mid-session nudges: off | low | medium | high (default medium). Stored in ~/.cadence/config.json and echoed back in start_day/get_today's preferences block. The server never acts on it — the agent reads it to self-govern how aggressively it surfaces Slack/Gmail/Calendar items.",
      inputSchema: InputSchema,
    },
    async (input) => wrap(handleSetNudgeLevel(ctx, input)),
  );
};

toolRegistrars.push(register);
