# Cadence

[![npm](https://img.shields.io/npm/v/@ofrusch/cadence.svg)](https://www.npmjs.com/package/@ofrusch/cadence)
[![license](https://img.shields.io/npm/l/@ofrusch/cadence.svg)](./LICENSE)
[![node](https://img.shields.io/node/v/@ofrusch/cadence.svg)](https://nodejs.org)

> A velocity-aware daily-planner MCP server for Claude.
> Learns how much you actually get done in a day, so it can plan smarter ones over time.

Cadence lives inside Claude Desktop and Claude Code. It tracks today's plan, prior-day carryovers, and possibly-forgotten completions; learns patterns about how you work (which categories you finish, which sources of work tend to slip, where your estimates drift); and quietly surfaces what's useful when it's useful. The agent is the UI.

```
┌─────────────────────────────┐  ┌─────────────────────────────┐
│  Claude Desktop             │  │  Claude Code (terminal)     │
└──────────────┬──────────────┘  └──────────────┬──────────────┘
               │ MCP stdio                       │ MCP stdio
               └────────────────┬────────────────┘
                                ▼
                ┌───────────────────────────────┐
                │   Cadence MCP server          │
                │   (18 cadence_* tools)        │
                └───────────────┬───────────────┘
                                ▼
                          ┌──────────┐
                          │  SQLite  │   ~/.cadence/cadence.db
                          └──────────┘
```

## Install

Requires Node 20+ and the [Claude Code CLI](https://claude.com/claude-code).

```bash
# 1. Register Cadence as an MCP server (user scope):
claude mcp add cadence --scope user -- npx -y @ofrusch/cadence

# 2. Install the slash commands + proactive-behavior snippet:
npx -y -p @ofrusch/cadence cadence-mcp install-skill
```

Restart Claude Code (`Cmd+Q`, then reopen). In any new session, type `/plan-today` to start — or just say hi, and Cadence will greet you about any forgotten check-offs from prior days.

### Claude Desktop

Edit `~/Library/Application Support/Claude/claude_desktop_config.json` (macOS) and add:

```jsonc
{
  "mcpServers": {
    "cadence": {
      "command": "npx",
      "args": ["-y", "@ofrusch/cadence"]
    }
  }
}
```

Run `npx -y -p @ofrusch/cadence cadence-mcp install-skill` to install the slash commands and snippet, then full-quit (Cmd+Q) and relaunch Claude Desktop.

## Slash commands

| Command | What it does |
|---|---|
| `/plan-today` | Interactive start-of-day flow. Surfaces forgotten check-offs, carryovers, and live external suggestions (GitHub + Jira if configured). |
| `/checkin` | 3-line progress summary with a pace heuristic. |
| `/checkoff <task>` | Mark a planned task done by fuzzy match. |
| `/wrap-up` | End-of-day reflection. Runs the pattern extractor. |
| `/cadence-setup` | Check which external integrations are wired up and walk through fixing any that aren't. |

## External integrations

### GitHub — via `gh` CLI

Cadence reads your review requests via the [GitHub CLI](https://cli.github.com).
If `gh` isn't installed or isn't authenticated, the agent will mention it once
and continue. To wire it up:

```bash
brew install gh   # or your platform's installer
gh auth login
```

Then in a Claude session, `/cadence-setup` will report ✓.

### Jira — via REST + API token

Set three env vars on the MCP server (pass them via the `env` field in the
`claude mcp add` command, or your `claude_desktop_config.json`):

| Env var | What |
|---|---|
| `CADENCE_JIRA_BASE_URL` | Your Atlassian site, e.g. `https://your-org.atlassian.net` |
| `CADENCE_JIRA_EMAIL` | Your Atlassian account email |
| `CADENCE_JIRA_TOKEN` | An API token from [id.atlassian.com](https://id.atlassian.com/manage-profile/security/api-tokens) |

Re-register the MCP server with env vars to pass them through:

```bash
claude mcp remove --scope user cadence
claude mcp add cadence --scope user \
  --env CADENCE_JIRA_BASE_URL=https://your-org.atlassian.net \
  --env CADENCE_JIRA_EMAIL=you@example.com \
  --env CADENCE_JIRA_TOKEN=YOUR-TOKEN \
  -- npx -y @ofrusch/cadence
```

### Slack — compose with the Slack MCP

Cadence intentionally doesn't ship a Slack integration. Add Anthropic's
reference Slack MCP separately:

```bash
claude mcp add slack --scope user -- npx -y @modelcontextprotocol/server-slack
```

When both servers are loaded, Claude will use the Slack MCP to find threads
that need follow-up and call `cadence_add_task` to add them to today's plan.
The proactive snippet (in `~/.claude/CLAUDE.md`) tells the agent to do this.

Cadence also acts proactively (via the injected CLAUDE.md snippet): it greets you on first message of a session if you have unresolved tasks, offers to check things off when you mention finishing work, and nudges you toward `/wrap-up` when you signal you're logging off.

## Tool reference

The MCP server exposes 18 `cadence_*` tools. They split into five groups:

### Day lifecycle

- **`cadence_start_day({ date? })`** → `{ date, carried_over, forgotten_check_offs, external_suggestions, user_patterns, yesterday_summary }`. Idempotent per local day.
- **`cadence_end_day({ notes? })`** → `{ date, completed, incomplete, new_patterns_recorded }`. Triggers the pattern extractor.

### Task CRUD

- `cadence_add_task({ text, source?, external_ref?, size_estimate?, category?, energy_tag? })`
- `cadence_check_off({ task_id, size_actual?, note? })`
- `cadence_carry_over({ task_id, reason })` — moves to tomorrow, increments `carry_count`.
- `cadence_confirm_carried({ task_id, reason })` — same as carry_over but signal-tagged `triggered_by: 'forgotten_check_off_prompt'`.
- `cadence_confirm_completed({ task_id, size_actual?, completed_on? })` — retroactive completion.
- `cadence_drop_task({ task_id, reason })`
- `cadence_update_task({ task_id, text?, size_estimate?, category?, energy_tag? })`

### Queries

- `cadence_get_today()` → `{ day, tasks }`
- `cadence_get_progress()` → `{ day, done, in_progress, planned, pace_note }`
- `cadence_get_velocity({ window_days?, group_by? })` → `{ totals, by_group?, patterns }`
- `cadence_search_tasks({ query?, status?, source?, category?, carried_at_least? })`

### External suggestions

All return `{ configured: boolean, missing: string[], items: T[] }` so the
agent can degrade gracefully when integrations aren't wired up.

- `cadence_get_jira_assigned()` → items shape `{ key, title, priority, status }` (requires the Jira env vars; see [External integrations](#external-integrations))
- `cadence_get_github_review_requests()` → items shape `{ repo, pr_number, title, author, age_hours, url }` (uses the `gh` CLI)

### Setup

- `cadence_status()` → `{ sources: { github: {configured, missing[]}, jira: {configured, missing[]} }, notes: [] }` — used by the `/cadence-setup` slash command.

### Pattern surface

- `cadence_record_pattern({ pattern_key, pattern_kind, observation, confidence, sample_size, supersedes_id? })`
- `cadence_get_patterns({ kind?, min_confidence?, limit? })`

## How the learning loop works

Every meaningful event becomes a signal in the `task_signals` table — estimates, completions (on-time or retroactive), carries (with reasons), procrastination markers (after `carry_count >= 3`).

`end_day` runs a rule-based extractor over the last 14 days:

- **Category completion rate.** ≥80% finished → `velocity` pattern. ≤30% → `procrastination` pattern.
- **Source carry rate.** ≥50% of tasks from a source carried at least once → `procrastination` pattern.
- **Size drift.** Mean `size_actual` differs from `size_estimate` by ≥0.5 buckets → `estimate_bias` pattern.

Patterns supersede earlier same-key ones rather than accumulating. `start_day` surfaces the top 5 to the agent so the next plan is informed.

## Configuration

All optional. Defaults work for most users.

| Env var | Default | What |
|---|---|---|
| `CADENCE_DB_PATH` | `~/.cadence/cadence.db` | SQLite location. |
| `CADENCE_TZ` | system timezone | IANA timezone for "today" semantics. |

## Privacy

Everything is local. The MCP server runs as a child process of your Claude client over stdio — there's no network traffic, no remote storage, no telemetry. The SQLite file lives at `~/.cadence/cadence.db` by default. Anthropic sees the tool calls and results just like any other MCP tool use; nothing leaves your machine outside the model context.

## Develop locally

```bash
git clone https://github.com/ofrusch/cadence.git
cd cadence
pnpm install
pnpm --filter @ofrusch/cadence build
pnpm --filter @ofrusch/cadence test
```

To point Claude Code at your local build instead of the published version:

```bash
claude mcp remove --scope user cadence
claude mcp add cadence --scope user -- node "$(pwd)/packages/server/dist/index.js"
```

For Builders Day participants, `bash scripts/install.sh` does the full local end-to-end (build, migrate, seed, register, install skill).

## Uninstall

```bash
claude mcp remove --scope user cadence

# Remove the snippet (manually):
#   Open ~/.claude/CLAUDE.md and delete the <!-- BEGIN cadence --> / <!-- END cadence --> block
# Remove the slash commands:
rm ~/.claude/commands/{plan-today,checkin,checkoff,wrap-up}.md
# Optionally drop the database:
rm -rf ~/.cadence
```

Or, if you cloned the repo: `bash scripts/uninstall.sh`.

## What's where

- `packages/server` — the MCP server (published as `@ofrusch/cadence`)
- `packages/skill` — source for the slash commands + CLAUDE.md snippet
- `scripts/` — local-clone install helpers (developers)
- `docs/superpowers/specs/` — design spec
- `docs/superpowers/plans/` — implementation plan
- `BUILDERS-DAY.md` — Builders Day handoff
- `CHANGELOG.md`

## Troubleshooting

See [TROUBLESHOOTING.md](./TROUBLESHOOTING.md). The most common gotchas:

- **Slash commands missing in a new session** — `claude mcp list` should show `cadence: ✓ Connected`. If it does, fully quit Claude Code (Cmd+Q) and reopen.
- **Stale tools after editing source** — rebuild (`pnpm --filter @ofrusch/cadence build`) and fully quit the Claude client.
- **Wrong date** — set `CADENCE_TZ` to your IANA zone (e.g. `America/New_York`).

## Contributing

Issues and PRs welcome at <https://github.com/ofrusch/cadence>. Run `pnpm typecheck && pnpm test` before opening a PR. New tools should ship with a Zod input schema and at least one contract test.

## License

MIT — see [LICENSE](./LICENSE).
