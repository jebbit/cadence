import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { wrap, toolRegistrars, type ToolContext } from './registry.js';

const InputSchema = z.object({
  task_id: z.string(),
  reason: z.string(),
});

type Input = z.infer<typeof InputSchema>;

export function handleConfirmCarried(_ctx: ToolContext, _input: Input) {
  // TODO(builder): implement against the spec at
  //   docs/superpowers/specs/2026-05-14-cadence-daily-planner-design.md §3.3
  // - Same mechanics as carry_over but signal payload includes
  //   { triggered_by: 'forgotten_check_off_prompt' }
  // - This lets the pattern extractor distinguish intentional defers from
  //   silent forgetting — an important signal for procrastination patterns
  // - Return the updated Task row
  throw new Error('not implemented: cadence_confirm_carried');
}

export const register = (server: McpServer, ctx: ToolContext): void => {
  server.registerTool(
    'cadence_confirm_carried',
    {
      description:
        "Same as carry_over but used specifically when the agent prompts about a forgotten check-off. The signal is tagged triggered_by='forgotten_check_off_prompt' so the pattern extractor can distinguish systematic forgetting from intentional deferral.",
      inputSchema: InputSchema,
    },
    async (input) => wrap(handleConfirmCarried(ctx, input)),
  );
};

toolRegistrars.push(register);
