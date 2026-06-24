import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { wrap, toolRegistrars, type ToolContext } from './registry.js';
import { configPath, getJiraActiveSprintOnly, jiraEnvOverridesActive, setJira } from '../user_config.js';

const InputSchema = z.object({
  base_url: z.string().url(),
  email: z.string().email(),
  token: z.string().min(1),
  active_sprint_only: z.boolean().optional(),
});

type Input = z.infer<typeof InputSchema>;

export type SetJiraResult = {
  ok: boolean;
  config_path: string;
  /** Token never echoed back; safe to render. */
  masked: { base_url: string; email: string; token_length: number; active_sprint_only: boolean };
  /** Non-empty when env vars are set and will override the file. */
  warnings: string[];
};

export function handleSetJiraCredentials(_ctx: ToolContext, input: Input): SetJiraResult {
  const baseUrl = input.base_url.replace(/\/+$/, '');

  setJira({
    base_url: baseUrl,
    email: input.email,
    token: input.token,
    ...(input.active_sprint_only === undefined ? {} : { active_sprint_only: input.active_sprint_only }),
  });

  const warnings: string[] = [];

  if (jiraEnvOverridesActive()) {
    warnings.push(
      'CADENCE_JIRA_* env vars are also set and will take precedence over this file on every server start. Unset them if you want the file values to be used.',
    );
  }

  return {
    ok: true,
    config_path: configPath(),
    masked: {
      base_url: baseUrl,
      email: input.email,
      token_length: input.token.length,
      active_sprint_only: getJiraActiveSprintOnly(),
    },
    warnings,
  };
}

export const register = (server: McpServer, ctx: ToolContext): void => {
  server.registerTool(
    'cadence_set_jira_credentials',
    {
      description:
        'Persists Jira credentials to ~/.cadence/config.json (mode 0600). The token is stored verbatim and is never echoed back from this or any other Cadence tool — only token_length is reported. Used by /cadence-setup. Returns { ok, config_path, masked, warnings }.',
      inputSchema: InputSchema,
    },
    async (input) => wrap(handleSetJiraCredentials(ctx, input)),
  );
};

toolRegistrars.push(register);
