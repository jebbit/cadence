# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.7.0] — 2026-07-08

The event-driven release. Cadence no longer depends on the session model
remembering it exists — a hook injects the day's state, and the server
auto-completes tasks it can prove are done.

### Added

- **SessionStart brief**: `cadence-mcp brief` prints a compact `<cadence-brief>` plan block; `install-skill` installs a Claude Code SessionStart hook (`startup|clear|compact`) that injects it into every session. `doctor` verifies the hook.
- **Evidence auto-completion**: open tasks with a Jira/GitHub `external_ref` are checked against their source (batched JQL / `gh pr view`, 2.5s timeboxes) at day start and via the new `cadence_reconcile_evidence` tool; done-at-the-source ⇒ checked off with a provenance signal.
- **`suggested` task status**: external suggestions materialize as `suggested`-status rows (deduped by `external_ref`); agents may suggest silently. Accept onto the plan — or reopen a mistaken completion — via `cadence_update_task({ status })` (`as_suggestion` on `cadence_add_task` creates them).
- **`daily:throughput` pattern**: median tasks-done-per-active-day, computed from data that arrives automatically; the brief warns when the plan outpaces it.
- **Day capacity**: `cadence_record_capacity` + `days.meeting_hours`/`capacity_note`; meeting load shows in the brief.
- **`/cadence-morning`**: headless-safe sweep (evidence, capacity from Calendar, Slack/Gmail commitments → suggestions, cross-refs) with a cron/launchd recipe in SETUP.md.

### Changed

- The CLAUDE.md snippet now reads the injected brief instead of orchestrating start-of-day: apply-with-undo replaces confirm-first (evidence-based completions are stated, not asked; suggestions are silent; only genuinely ambiguous items prompt, in one compact question). Agents always infer `category`/`size_estimate`/`energy_tag`.
- `/cadence-wrap-up` reconciles evidence first and drafts the reflection for you; `/cadence-plan-today` sweeps suggestions and cites throughput.
- `cadence_start_day` result gains `suggested_tasks` and `auto_completed`.

### Migration

- One migration (`0001`): adds nullable `meeting_hours` and `capacity_note` columns to `days`. Non-destructive.

## [0.6.0] — 2026-06-24

### Added

- Jira pulls can filter to the active sprint (`jira.active_sprint_only`, default on; toggle via `/cadence-setup` or `cadence_set_jira_credentials`).
- Lazy automatic day rollover: opening or touching Cadence on a new day auto-closes the prior open day (running pattern extraction), carries its open tasks forward, and opens today — no manual end/start step.
- `cadence_set_reflection` tool to add reflection notes to a day auto-closed overnight.
- Tunable proactivity (`nudges.level`: off/low/medium/high, default medium) via `cadence_set_nudge_level`, surfaced in `start_day`/`get_today` as a `preferences` block and documented in `PROACTIVITY.md`.
- Select-all-that-apply pickers for `/cadence-checkoff` and `/cadence-checkin`.

### Changed

- Untouched prior-day tasks now auto-carry forward (surfacing as carryovers) instead of nagging as forgotten check-offs, except for days that were never started.

No database migration required.

## [0.5.0] — 2026-05-21

### Added

- **`install.sh` — a one-line installer** at
  `https://raw.githubusercontent.com/jebbit/cadence/main/install.sh`. Detects
  Node, Claude Code, and Claude Desktop; registers Cadence with whichever
  clients are present; installs slash commands and the CLAUDE.md snippet.
- **`cadence-mcp install-desktop`** — registers Cadence in Claude Desktop's
  JSON config atomically and idempotently. Replaces the hand-edit-JSON step
  the README used to require.
- **`cadence-mcp uninstall-desktop`** — paired remover.
- **`cadence-mcp doctor`** — diagnostic report covering Node + package
  versions, MCP registration (Claude Code + Desktop), DB row counts and
  last activity, and live integration probes for GitHub (`gh auth status`)
  and Jira (`/rest/api/3/myself`, 3-second timeout).
- **`CADENCE_DESKTOP_CONFIG_PATH` env var** to sandbox the Desktop config
  location (used by tests).

### Changed

- README install section collapses to the one-liner. Manual two-step npx
  flow stays documented as the alternative.
- All `github.com/ofrusch/cadence` URL references → `github.com/jebbit/cadence`.
  The npm package name `@ofrusch/cadence` is unchanged.

## [0.4.1] — 2026-05-21

### Changed (breaking for existing users)

- **All slash commands now carry the `cadence-` prefix** for namespacing
  consistency with `/cadence-setup`:
  - `/plan-today` → `/cadence-plan-today`
  - `/checkin`    → `/cadence-checkin`
  - `/checkoff`   → `/cadence-checkoff`
  - `/wrap-up`    → `/cadence-wrap-up`
- `install-skill` now removes the old unprefixed `.md` files from
  `~/.claude/commands/` during install, so upgraders don't end up with
  both old and new commands.
- CLAUDE.md snippet, SKILL.md, README tables, and all internal references
  updated to use the new names. The next `install-skill` run will refresh
  the snippet in place.

## [0.4.0] — 2026-05-21

### Added

- **Cross-reference layer.** When a Gmail/Calendar/Slack MCP is loaded
  alongside Cadence, Claude can connect external items to planned tasks
  and persist the link as a `pattern_inference` signal. Two new tools:
  - `cadence_record_cross_reference({ task_id, source, ref, snippet?, confidence })`
    — persists a link. Source is one of `gmail | calendar | slack |
    github | jira | other`.
  - `cadence_get_cross_references({ task_id?, window_days? })` — queries
    recent links, default window 7 days.
- **CLAUDE.md snippet teaches the flow.** After `start_day`, if a
  Google/Slack MCP is available, the agent pulls recent items and records
  cross-references for the matches, then surfaces a tight summary to the
  user ("'finish OIDC migration' was mentioned in 2 emails and your 2pm
  meeting"). Composition pattern is the same as Slack from 0.2.0 —
  Cadence doesn't bake in OAuth.
- `/cadence-setup` mentions the Google MCP composition option.

### Notes

- The matching is done by Claude (the agent calling Cadence), not by
  Cadence itself. Cadence persists the agent's judgment; it does not call
  out to any LLM. The "everything local" privacy claim still holds — the
  Google MCP is a separate process with its own outbound traffic.

## [0.3.1] — 2026-05-21

### Changed

- **`/cadence-setup` now leads with the env-var path for Jira credentials.**
  The conversational paste-in-chat flow is offered as a secondary option,
  since the token ends up in the Claude Code transcript. READMEs updated to
  match.

## [0.3.0] — 2026-05-21

### Added

- **Persistent user config at `~/.cadence/config.json`** (mode 0600). Jira
  credentials live here when set via the new tools; env vars still take
  precedence field-by-field. `CADENCE_CONFIG_PATH` lets tests/sandboxes
  override the location.
- **`cadence_set_jira_credentials({ base_url, email, token })`** — writes
  the credentials atomically with 0600 permissions. Returns a masked
  payload (token length only, never the value). Warns when env vars are
  set and would override the file.
- **`cadence_clear_jira_credentials()`** — drops just the Jira block.
- **`cadence_status` now includes `config_path`** and a `source` field per
  integration (`'env' | 'file' | 'none'`) so the agent can explain
  precisely where credentials are coming from.
- **`/cadence-setup` is now a conversational wizard** — it walks the user
  through providing the three Jira fields and writes them via the new
  tool. No `claude mcp remove` / re-register dance.

### Changed

- Jira hint messages now point users at `/cadence-setup` instead of env
  vars (env vars still work for power users).

## [0.2.0] — 2026-05-21

### Changed (breaking)

- **External source tool return shape.** `cadence_get_jira_assigned` and
  `cadence_get_github_review_requests` now return
  `{ configured: boolean, missing: string[], items: T[] }` instead of a
  bare array. Callers must read `.items`. Lets the agent degrade
  gracefully when integrations aren't wired up.
- **`cadence_start_day` response shape.** Adds `unconfigured_sources: []`
  so the agent can surface "you haven't set up Jira yet" once per session.
- **Removed `cadence_get_slack_followups`.** Cadence no longer ships a
  Slack stub. If you want Slack-driven planning, add a Slack MCP server
  (e.g. `@modelcontextprotocol/server-slack`) alongside Cadence — the
  agent will compose them with `cadence_add_task` automatically. The
  proactive snippet now instructs the agent to do this.
- **Dropped the fixtures directory from the package.** Both remaining
  external tools now hit live APIs.

### Added

- **Real GitHub integration** via the `gh` CLI. Uses
  `gh search prs --review-requested @me`. Falls back to
  `configured: false` with actionable hints when `gh` is missing or
  unauthed.
- **Real Jira integration** via the Atlassian REST API. Requires
  `CADENCE_JIRA_BASE_URL`, `CADENCE_JIRA_EMAIL`, and `CADENCE_JIRA_TOKEN`
  env vars. Hits `/rest/api/3/search/jql` with `assignee = currentUser()
  AND statusCategory != Done`.
- **`cadence_status` tool** — aggregates the `configured` state of every
  external integration plus composition notes (e.g. about Slack MCP).
- **`/cadence-setup` slash command** that walks the user through
  whichever integrations need wiring up.
- `CADENCE_DISABLE_GH=1` env var to suppress the `gh` subprocess
  (useful for tests).

## [0.1.0] — 2026-05-19

### Added

- Initial release. MCP server (`cadence-mcp`) over stdio, backed by local SQLite.
- 18 tools covering the full daily-planner lifecycle: `start_day`, `end_day`,
  `add_task`, `check_off`, `carry_over`, `confirm_carried`, `confirm_completed`,
  `drop_task`, `update_task`, `get_today`, `get_progress`, `get_velocity`,
  `search_tasks`, `record_pattern`, `get_patterns`, `get_jira_assigned`,
  `get_slack_followups`, `get_github_review_requests`.
- Idempotent `start_day` per local day; 6-hour suppression on forgotten check-offs.
- Rule-based pattern extractor: category completion rate, source carry rate,
  and size-estimate-vs-actual drift. Supersedes older same-key patterns.
- `install-skill` subcommand — copies four slash commands (`/plan-today`,
  `/checkin`, `/checkoff`, `/wrap-up`) into `~/.claude/commands/` and injects
  the proactive-behavior snippet into `~/.claude/CLAUDE.md`.
- Reproducible seed script (`pnpm seed`) producing 14 days of fake history.
- Vitest suite — 25 tests covering domain helpers, tool contracts, and
  start_day idempotency + forgotten-task suppression.

[Unreleased]: https://github.com/jebbit/cadence/compare/v0.6.0...HEAD
[0.6.0]: https://github.com/jebbit/cadence/compare/v0.5.0...v0.6.0
[0.5.0]: https://github.com/jebbit/cadence/releases/tag/v0.5.0
[0.4.1]: https://github.com/jebbit/cadence/releases/tag/v0.4.1
[0.4.0]: https://github.com/jebbit/cadence/releases/tag/v0.4.0
[0.3.1]: https://github.com/jebbit/cadence/releases/tag/v0.3.1
[0.3.0]: https://github.com/jebbit/cadence/releases/tag/v0.3.0
[0.2.0]: https://github.com/jebbit/cadence/releases/tag/v0.2.0
[0.1.0]: https://github.com/jebbit/cadence/releases/tag/v0.1.0
