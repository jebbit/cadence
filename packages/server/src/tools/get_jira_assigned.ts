import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { wrap, toolRegistrars, type ToolContext } from './registry.js';
import { configured, unconfigured, type ExternalSourceResult } from './_external.js';
import { getJiraConfig, getJiraActiveSprintOnly, type ConfigSource } from '../user_config.js';

const InputSchema = z.object({});

type Input = z.infer<typeof InputSchema>;

export type JiraItem = {
  key: string;
  title: string;
  priority: string;
  status: string;
};

type JiraIssueRow = {
  key: string;
  fields: {
    summary: string;
    priority: { name: string } | null;
    status: { name: string };
  };
};

export function checkJiraConfig(): { configured: boolean; missing: string[]; source: ConfigSource } {
  const { missing, source } = getJiraConfig();
  return { configured: missing.length === 0, missing, source };
}

export function buildJiraJql(activeSprintOnly: boolean): string {
  const base = 'assignee = currentUser() AND statusCategory != Done';

  return activeSprintOnly ? `${base} AND sprint in openSprints()` : base;
}

export async function handleGetJiraAssigned(): Promise<ExternalSourceResult<JiraItem>> {
  const { config, missing } = getJiraConfig();
  if (!config) return unconfigured(missing);

  const auth = Buffer.from(`${config.email}:${config.token}`).toString('base64');
  const jql = buildJiraJql(getJiraActiveSprintOnly());
  const url = `${config.baseUrl}/rest/api/3/search/jql?jql=${encodeURIComponent(jql)}&fields=summary,priority,status&maxResults=50`;

  let response: Response;
  try {
    response = await fetch(url, {
      headers: {
        Authorization: `Basic ${auth}`,
        Accept: 'application/json',
      },
      signal: AbortSignal.timeout(2500),
    });
  } catch (err) {
    return unconfigured([`Jira request failed: ${(err as Error).message}`]);
  }

  if (!response.ok) {
    if (response.status === 401 || response.status === 403) {
      return unconfigured(['Jira rejected the credentials. Re-run /cadence-setup to update them.']);
    }

    return unconfigured([`Jira returned HTTP ${response.status}`]);
  }

  let payload: { issues: JiraIssueRow[] };
  try {
    payload = (await response.json()) as { issues: JiraIssueRow[] };
  } catch {
    return unconfigured(['Jira returned non-JSON response']);
  }

  const items: JiraItem[] = (payload.issues ?? []).map((row) => ({
    key: row.key,
    title: row.fields.summary,
    priority: row.fields.priority?.name ?? 'None',
    status: row.fields.status.name,
  }));

  return configured(items);
}

export const register = (server: McpServer, _ctx: ToolContext): void => {
  server.registerTool(
    'cadence_get_jira_assigned',
    {
      description:
        'Returns Jira issues assigned to the user via the Atlassian REST API. Credentials come from ~/.cadence/config.json (set via cadence_set_jira_credentials or /cadence-setup) or from the CADENCE_JIRA_BASE_URL/EMAIL/TOKEN env vars. Returns { configured, missing, items } so the agent can surface setup hints when not wired up.',
      inputSchema: InputSchema,
    },
    async (_input: Input) => wrap(await handleGetJiraAssigned()),
  );
};

toolRegistrars.push(register);
