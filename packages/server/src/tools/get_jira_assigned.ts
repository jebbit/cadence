import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { wrap, toolRegistrars, type ToolContext } from './registry.js';
import { configured, unconfigured, type ExternalSourceResult } from './_external.js';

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

const HINT_BASE = 'Set CADENCE_JIRA_BASE_URL (e.g. https://your-org.atlassian.net)';
const HINT_EMAIL = 'Set CADENCE_JIRA_EMAIL to your Atlassian account email';
const HINT_TOKEN =
  'Set CADENCE_JIRA_TOKEN to an API token from https://id.atlassian.com/manage-profile/security/api-tokens';

type JiraConfig = {
  baseUrl: string;
  email: string;
  token: string;
};

export function readJiraConfig(): { config: JiraConfig | null; missing: string[] } {
  const baseUrl = process.env.CADENCE_JIRA_BASE_URL;
  const email = process.env.CADENCE_JIRA_EMAIL;
  const token = process.env.CADENCE_JIRA_TOKEN;
  const missing: string[] = [];

  if (!baseUrl) missing.push(HINT_BASE);
  if (!email) missing.push(HINT_EMAIL);
  if (!token) missing.push(HINT_TOKEN);

  if (missing.length > 0) return { config: null, missing };

  return {
    config: { baseUrl: baseUrl!.replace(/\/+$/, ''), email: email!, token: token! },
    missing: [],
  };
}

export function checkJiraConfig(): { configured: boolean; missing: string[] } {
  const { missing } = readJiraConfig();
  return { configured: missing.length === 0, missing };
}

export async function handleGetJiraAssigned(): Promise<ExternalSourceResult<JiraItem>> {
  const { config, missing } = readJiraConfig();
  if (!config) return unconfigured(missing);

  const auth = Buffer.from(`${config.email}:${config.token}`).toString('base64');
  const jql = 'assignee = currentUser() AND statusCategory != Done';
  const url = `${config.baseUrl}/rest/api/3/search/jql?jql=${encodeURIComponent(jql)}&fields=summary,priority,status&maxResults=50`;

  let response: Response;
  try {
    response = await fetch(url, {
      headers: {
        Authorization: `Basic ${auth}`,
        Accept: 'application/json',
      },
    });
  } catch (err) {
    return unconfigured([`Jira request failed: ${(err as Error).message}`]);
  }

  if (!response.ok) {
    if (response.status === 401 || response.status === 403) {
      return unconfigured(['Jira rejected the credentials. Re-check CADENCE_JIRA_EMAIL + CADENCE_JIRA_TOKEN.']);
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
        'Returns Jira issues assigned to the user via the Atlassian REST API. Requires CADENCE_JIRA_BASE_URL, CADENCE_JIRA_EMAIL, and CADENCE_JIRA_TOKEN env vars. Returns { configured, missing, items } so the agent can surface setup hints when the integration is not wired up.',
      inputSchema: InputSchema,
    },
    async (_input: Input) => wrap(await handleGetJiraAssigned()),
  );
};

toolRegistrars.push(register);
