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
                │   (22 cadence_* tools)        │
                └───────────────┬───────────────┘
                                ▼
                          ┌──────────┐
                          │  SQLite  │   ~/.cadence/cadence.db
                          └──────────┘
```

## Install

Requires Node 20+ and either [Claude Code](https://claude.com/claude-code) or
[Claude Desktop](https://claude.ai/download).

```bash
curl -fsSL https://raw.githubusercontent.com/jebbit/cadence/main/install.sh | bash
```

That registers Cadence with whichever Claude clients you have installed, drops the
slash commands into `~/.claude/commands/`, injects the proactive-behavior snippet
into `~/.claude/CLAUDE.md`, and installs a SessionStart hook (Claude Code) that
runs `cadence-mcp brief` at the start of every session. The brief injects the
day's plan — plus any tasks Cadence auto-completed from Jira/GitHub evidence and
any queued suggestions — straight into context, so the model doesn't have to
remember to look. Restart Claude (`Cmd+Q`, then reopen). In any new session, type
`/cadence-plan-today` to start.

To verify everything's wired up, run:

```bash
npx -y -p @ofrusch/cadence cadence-mcp doctor
```

### Manual install

If you'd rather not pipe a script to bash:

```bash
# Claude Code:
claude mcp add cadence --scope user -- npx -y @ofrusch/cadence

# Claude Desktop:
npx -y -p @ofrusch/cadence cadence-mcp install-desktop

# Slash commands + CLAUDE.md snippet:
npx -y -p @ofrusch/cadence cadence-mcp install-skill
```

## Slash commands

| Command | What it does |
|---|---|
| `/cadence-plan-today` | Interactive start-of-day flow. Surfaces forgotten check-offs, carryovers, and live external suggestions (GitHub + Jira if configured). |
| `/cadence-checkin` | 3-line progress summary with a pace heuristic. |
| `/cadence-checkoff <task>` | Mark a planned task done by fuzzy match. |
| `/cadence-wrap-up` | End-of-day reflection. Reconciles evidence first, then walks the remainder; drafts the reflection for you. Runs the pattern extractor. |
| `/cadence-morning` | Headless-safe morning sweep — reconciles Jira/GitHub evidence, records meeting load from Calendar, turns Slack/Gmail commitments into suggestions, then prints a digest. Run via `claude -p "/cadence-morning"` on a schedule (see SETUP.md). |
| `/cadence-setup` | Check which external integrations are wired up and walk through fixing any that aren't. |

## External integrations

After installing, run `/cadence-setup` in a Claude session. It checks which
integrations are wired up and walks you through fixing whichever ones aren't.

### GitHub — via `gh` CLI

Cadence reads your review requests via the [GitHub CLI](https://cli.github.com).
Install `gh` and authenticate once:

```bash
brew install gh   # or your platform's installer
gh auth login
```

No further config — `/cadence-setup` will report ✓.

### Jira — via REST + API token

Two options. Run `/cadence-setup` in any Claude session and it'll walk you
through whichever you pick.

**Recommended — env vars.** The token never goes through your Claude
transcript. Add to your shell rc (`~/.zshrc`, `~/.bashrc`, etc.):

```bash
export CADENCE_JIRA_BASE_URL="https://your-org.atlassian.net"
export CADENCE_JIRA_EMAIL="you@example.com"
export CADENCE_JIRA_TOKEN="<token from https://id.atlassian.com/manage-profile/security/api-tokens>"
```

Restart your shell, then run `/cadence-setup` to verify.

**Conversational — paste in chat.** Faster but the token ends up in your
Claude Code transcript. `/cadence-setup` will prompt for your site URL,
email, and API token, then save them to `~/.cadence/config.json` (mode
0600). Use this if you understand the tradeoff.

Env vars take precedence over the config file, field by field.

### Slack / Gmail / Calendar — compose with their MCPs

Cadence doesn't ship Slack, Gmail, or Calendar integrations directly.
Install whichever MCP servers you want alongside Cadence:

```bash
claude mcp add slack --scope user -- npx -y @modelcontextprotocol/server-slack
claude mcp add gmail --scope user -- npx -y @modelcontextprotocol/server-gmail
# Pick any Google MCP — Cadence doesn't care which.
```

When any of these are loaded, Claude does two things:

1. **Adds new items as tasks.** The agent surfaces Slack followups,
   calendar prep, and emails you owe replies to, calling
   `cadence_add_task` with the right source.
2. **Cross-references existing tasks.** After `cadence_start_day`, the
   agent pulls recent items from the connected MCPs and links any that
   plausibly mention today's planned tasks via
   `cadence_record_cross_reference`. You see one tight summary instead
   of a flood — something like "'finish OIDC migration' came up in 2
   emails and your 2pm meeting."

The matching judgment is done by Claude (the agent calling Cadence);
Cadence persists the link as a `pattern_inference` signal. No outbound
network calls from Cadence itself.

Cadence also acts proactively (via the injected CLAUDE.md snippet): it greets you on first message of a session if you have unresolved tasks, offers to check things off when you mention finishing work, and nudges you toward `/cadence-wrap-up` when you signal you're logging off.

## Tool reference

The MCP server exposes 24 `cadence_*` tools. They split into six groups:

### Day lifecycle

- **`cadence_start_day({ date? })`** → `{ date, carried_over, forgotten_check_offs, external_suggestions, suggested_tasks, auto_completed, unconfigured_sources, user_patterns, yesterday_summary, preferences }`. Idempotent per local day. Reconciles Jira/GitHub evidence and materializes suggestions as it runs. (You rarely call this directly — the SessionStart brief does.)
- **`cadence_reconcile_evidence()`** → `{ auto_completed }`. Checks today's open tasks that carry an `external_ref` against Jira/GitHub and auto-completes any the source says are done, with a provenance signal. Call before wrap-up or when syncing.
- **`cadence_record_capacity({ date?, meeting_hours, note? })`** → the updated day row. Stores the day's meeting load (typically computed from a Calendar MCP); shows in the brief.
- **`cadence_end_day({ notes? })`** → `{ date, completed, incomplete, new_patterns_recorded }`. Triggers the pattern extractor.

### Task CRUD

- `cadence_add_task({ text, source?, external_ref?, size_estimate?, category?, energy_tag?, as_suggestion? })` — `as_suggestion: true` records a non-committal suggestion (status `suggested`) instead of a planned task.
- `cadence_check_off({ task_id, size_actual?, note? })`
- `cadence_carry_over({ task_id, reason })` — moves to tomorrow, increments `carry_count`.
- `cadence_confirm_carried({ task_id, reason })` — same as carry_over but signal-tagged `triggered_by: 'forgotten_check_off_prompt'`.
- `cadence_confirm_completed({ task_id, size_actual?, completed_on? })` — retroactive completion.
- `cadence_drop_task({ task_id, reason })`
- `cadence_update_task({ task_id, text?, size_estimate?, category?, energy_tag?, status? })` — `status` (`planned`\|`in_progress`) accepts a suggested task onto the plan or reopens a task completed by mistake (clears `done_at`).

### Queries

- `cadence_get_today()` → `{ day, tasks }`
- `cadence_get_progress()` → `{ day, done, in_progress, planned, pace_note }`
- `cadence_get_velocity({ window_days?, group_by? })` → `{ totals, by_group?, patterns }`
- `cadence_search_tasks({ query?, status?, source?, category?, carried_at_least? })`

### External suggestions

All return `{ configured: boolean, missing: string[], items: T[] }` so the
agent can degrade gracefully when integrations aren't wired up.

- `cadence_get_jira_assigned()` → items shape `{ key, title, priority, status }` (requires Jira credentials — run `/cadence-setup` or see [External integrations](#external-integrations))
- `cadence_get_github_review_requests()` → items shape `{ repo, pr_number, title, author, age_hours, url }` (uses the `gh` CLI)

### Setup

- `cadence_status()` → `{ config_path, sources: { github, jira }, notes: [] }`. Each source reports `{ configured, missing[], source: 'env' | 'file' | 'none' }`. Used by `/cadence-setup`.
- `cadence_set_jira_credentials({ base_url, email, token })` → writes Jira creds to `~/.cadence/config.json` (mode 0600). Token never echoed back.
- `cadence_clear_jira_credentials()` → drops just the Jira block from the config file.

### Cross-reference

When a Gmail/Calendar/Slack MCP is loaded alongside Cadence, the agent links
external items to planned tasks via these two tools. Stored as
`pattern_inference` task signals — no new table.

- `cadence_record_cross_reference({ task_id, source, ref, snippet?, confidence })` — record a link. `source` is one of `gmail | calendar | slack | github | jira | other`.
- `cadence_get_cross_references({ task_id?, window_days? })` — recent links; default window 7 days.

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

Cadence keeps state in two files under `~/.cadence/`:

| Path | What |
|---|---|
| `~/.cadence/cadence.db` | SQLite database — tasks, patterns, signals. |
| `~/.cadence/config.json` | Persistent integration credentials (Jira). Mode 0600. Written by `cadence_set_jira_credentials`. |

Env vars (all optional):

| Env var | Default | What |
|---|---|---|
| `CADENCE_DB_PATH` | `~/.cadence/cadence.db` | Override SQLite path. |
| `CADENCE_CONFIG_PATH` | `~/.cadence/config.json` | Override config-file path. |
| `CADENCE_TZ` | system timezone | IANA timezone for "today" semantics. |
| `CADENCE_JIRA_BASE_URL` | (from `config.json`) | Override the Atlassian site URL. |
| `CADENCE_JIRA_EMAIL` | (from `config.json`) | Override the Atlassian email. |
| `CADENCE_JIRA_TOKEN` | (from `config.json`) | Override the Jira API token. |
| `CADENCE_DISABLE_GH` | unset | Set to `1` to suppress the `gh` subprocess. |

Env vars take precedence over the config file, field-by-field.

## Privacy

Everything is local. The MCP server runs as a child process of your Claude client over stdio — there's no network traffic, no remote storage, no telemetry. The SQLite file lives at `~/.cadence/cadence.db` by default. Anthropic sees the tool calls and results just like any other MCP tool use; nothing leaves your machine outside the model context.

## Develop locally

```bash
git clone https://github.com/jebbit/cadence.git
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
rm ~/.claude/commands/cadence-{plan-today,checkin,checkoff,wrap-up,setup}.md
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

Issues and PRs welcome at <https://github.com/jebbit/cadence>. Run `pnpm typecheck && pnpm test` before opening a PR. New tools should ship with a Zod input schema and at least one contract test.

## License

MIT — see [LICENSE](./LICENSE).
