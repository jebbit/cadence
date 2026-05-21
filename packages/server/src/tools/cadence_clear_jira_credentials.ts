import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { wrap, toolRegistrars, type ToolContext } from './registry.js';
import { clearJira, configPath } from '../user_config.js';

const InputSchema = z.object({});

type Input = z.infer<typeof InputSchema>;

export type ClearJiraResult = {
  ok: boolean;
  config_path: string;
};

export function handleClearJiraCredentials(_ctx: ToolContext, _input: Input): ClearJiraResult {
  clearJira();

  return { ok: true, config_path: configPath() };
}

export const register = (server: McpServer, ctx: ToolContext): void => {
  server.registerTool(
    'cadence_clear_jira_credentials',
    {
      description:
        'Removes Jira credentials from ~/.cadence/config.json. Leaves any other config intact. Returns { ok, config_path }.',
      inputSchema: InputSchema,
    },
    async (input) => wrap(handleClearJiraCredentials(ctx, input)),
  );
};

toolRegistrars.push(register);
