import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { wrap, toolRegistrars, type ToolContext } from './registry.js';
import { checkGithubConfig } from './get_github_review_requests.js';
import { checkJiraConfig } from './get_jira_assigned.js';
import { configPath, type ConfigSource } from '../user_config.js';

const InputSchema = z.object({});

type Input = z.infer<typeof InputSchema>;

export type SourceStatus = {
  configured: boolean;
  missing: string[];
  /** Where the config came from — env vars override the file. */
  source?: ConfigSource;
};

export type CadenceStatusResult = {
  config_path: string;
  sources: {
    github: SourceStatus;
    jira: SourceStatus;
  };
  notes: string[];
};

export function handleCadenceStatus(_ctx: ToolContext, _input: Input): CadenceStatusResult {
  const github = checkGithubConfig();
  const jira = checkJiraConfig();
  const notes: string[] = [];

  notes.push(
    'Slack followups are not built into Cadence. If you want Slack-driven planning, install a Slack MCP separately (e.g. @modelcontextprotocol/server-slack) and the agent will compose them with cadence_add_task automatically.',
  );

  return {
    config_path: configPath(),
    sources: { github, jira },
    notes,
  };
}

export const register = (server: McpServer, ctx: ToolContext): void => {
  server.registerTool(
    'cadence_status',
    {
      description:
        'Returns whether each external integration is configured, where the config came from (env vs. file), and the absolute path to ~/.cadence/config.json. Used by /cadence-setup to guide the user through wiring up any missing sources.',
      inputSchema: InputSchema,
    },
    async (input) => wrap(handleCadenceStatus(ctx, input)),
  );
};

toolRegistrars.push(register);
