import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { toolRegistrars } from './registry.js';

// Re-export everything from registry so existing callers work unchanged.
export { toolRegistrars, wrap, type ToolContext, type ToolRegistrar } from './registry.js';

// Tool imports — each file pushes its registrar onto toolRegistrars at module load.
// These are listed alphabetically.
import './add_task.js';
import './cadence_clear_jira_credentials.js';
import './cadence_get_cross_references.js';
import './cadence_record_cross_reference.js';
import './cadence_set_nudge_level.js';
import './cadence_set_jira_credentials.js';
import './cadence_set_reflection.js';
import './cadence_status.js';
import './carry_over.js';
import './check_off.js';
import './confirm_carried.js';
import './confirm_completed.js';
import './drop_task.js';
import './end_day.js';
import './get_github_review_requests.js';
import './get_jira_assigned.js';
import './get_patterns.js';
import './get_progress.js';
import './get_today.js';
import './get_velocity.js';
import './record_capacity.js';
import './record_pattern.js';
import './reconcile_evidence.js';
import './search_tasks.js';
import './start_day.js';
import './update_task.js';

export function registerAllTools(server: McpServer, ctx: Parameters<typeof toolRegistrars[0]>[1]): void {
  for (const register of toolRegistrars) register(server, ctx);
}
