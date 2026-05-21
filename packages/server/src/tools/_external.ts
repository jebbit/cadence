/**
 * Common return type for external-source tools (GitHub, Jira, …).
 *
 * Tools that need outside config (CLIs, env vars, network) return this shape
 * so the agent can degrade gracefully when nothing is wired up yet. The
 * `missing` strings are written as human-readable next-step hints — the
 * proactive CLAUDE.md snippet tells Claude to surface them once per session.
 */
export type ExternalSourceResult<T> = {
  configured: boolean;
  /** Empty when configured; otherwise one or more actionable next steps. */
  missing: string[];
  items: T[];
};

export function unconfigured<T>(missing: string[]): ExternalSourceResult<T> {
  return { configured: false, missing, items: [] };
}

export function configured<T>(items: T[]): ExternalSourceResult<T> {
  return { configured: true, missing: [], items };
}
