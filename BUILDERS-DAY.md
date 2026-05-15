# Cadence — Builders Day handoff

## What this is

Cadence is a velocity-aware daily planner that lives inside Claude Desktop
and Claude Code. The agent learns how much you actually get done in a day,
what you finish fast, what you procrastinate on — and uses that to plan
smarter days over time. Two surfaces (Claude Desktop, Claude Code), one
brain (an MCP server backed by local SQLite).

The interesting thing isn't a todo list. It's the learning loop: every
`end_day` runs a pattern extractor that writes new observations to a
`user_patterns` table. The agent reads those patterns at `start_day` and
uses them to calibrate the next day's plan — overcommit detection,
source-specific estimate bias, energy-aware ordering.

## What's done (you don't have to write this)

- pnpm workspace + TypeScript config + Drizzle setup
- Full SQLite schema and generated migration (7 tables)
- MCP server bootstrap with stdio transport
- All 18 tool files registered with their Zod input schemas — handler
  bodies throw `not implemented`
- 5 domain helper files (ids, time, days, tasks, signals) — signatures
  defined, bodies throw
- 3 external-source fixture JSON files (Jira, Slack, GitHub)
- Claude skill bundle (SKILL.md, CADENCE-CLAUDE.md, 4 slash command files)
- Skill install/uninstall scripts (idempotent CLAUDE.md injection)
- Top-level install script: builds, runs migrations, registers MCP server
  in Claude Desktop + Claude Code configs, injects the CLAUDE.md snippet

## What you're building

The core scaffold work is implementing the tool handlers and the learning
loop. Roughly in priority order:

### 1. Domain helpers — `packages/server/src/domain/`

Start here. Every tool handler depends on these. They're small:

- `ids.ts` — one-line ulid wrapper
- `time.ts` — luxon-based date helpers (todayInTz, daysAgo, parseISODate, nowIso, hoursBetween)
- `days.ts` — ensureDay (find-or-create), getDayByDate
- `tasks.ts` — getTaskById, tasksForDay, parseCarryReasons, appendCarryReason
- `signals.ts` — recordSignal (one row insert into task_signals)

### 2. MCP tool handlers — `packages/server/src/tools/`

Implement the 18 tool handlers per the spec at
`docs/superpowers/specs/2026-05-14-cadence-daily-planner-design.md` §3.
Each file already has the right name, input schema, and registration glue.
You're filling in the body.

Suggested order:
- Simplest first: `get_today`, `add_task`, `check_off`, `carry_over`,
  `drop_task`, `update_task`, `get_progress`, `search_tasks`,
  `confirm_completed`, `confirm_carried`
- External stubs (fixture-readers): `get_jira_assigned`,
  `get_slack_followups`, `get_github_review_requests`
- Pattern surface: `record_pattern`, `get_patterns`
- Velocity: `get_velocity`
- The two big ones: `start_day` (carried-vs-forgotten split + idempotency
  + 6-hour suppression + external_suggestions assembly) and `end_day`
  (calls the pattern extractor)

### 3. Pattern extractor — `packages/server/src/patterns/extract.ts`

This is the learning loop. See `packages/server/src/patterns/README.md`
for the contract and three approach options (rule-based, LLM-based, hybrid).
Roughly half a day of focused work.

### 4. Seed script — `packages/server/seed/seed.ts`

See `packages/server/seed/README.md`. Reproducible 14 days of fake history
so you have something to develop the pattern extractor against.

### 5. Tighten the proactive-behavior prompt

Once the tools work, run the agent against real use. Watch where it's
noisy or wrong. Revise `packages/skill/CADENCE-CLAUDE.md`. Re-run
`bash packages/skill/install.sh` to push changes; restart Claude Desktop.

The two most common early failures the prompt should already be guarding
against:
- The agent narrating every tool call ("Don't narrate" rule)
- The agent re-asking about forgotten tasks within the same session
  ("Never re-prompt" rule)

### 6. Polish the demo

Use the seeded data to construct a 5-minute walkthrough:

1. Fresh Claude Desktop session. Ask anything innocuous.
2. The agent prompts about forgotten check-offs from seeded history.
3. Walk through resolution: "yes I did that one, carry that one, drop that one."
4. Ask "what have you learned about how I work?" → patterns surface.
5. Mention starting new work mid-session → agent offers to add it.
6. Say "calling it a day" → agent wraps up + new patterns get recorded.

## Stretch goals (rough difficulty order)

- Wire one real integration. GitHub is easiest — `gh api` from a tool, no OAuth.
- Add per-project CLAUDE.md override support.
- Add a `cadence_explain_pattern` tool — "why do you think that?"
- Build a tiny CLI (`cadence today`) that doesn't need Claude.
- Anything else you want.

## What I'd skip

- Real OAuth for Slack/Jira (you'll lose half a day).
- Multi-user / auth.
- A web UI (deliberately cut — the skill IS the UI).

## Where things will probably break

- Timezones on first run. If `start_day` returns a date that's a day off,
  set `CADENCE_TZ` explicitly in `.env`.
- MCP config path on Linux. The install script picks the standard location;
  if your Claude Desktop install differs, edit manually (see
  TROUBLESHOOTING.md).
- Claude Desktop caches MCP server connections. Full-quit (Cmd+Q on macOS),
  not just close the window, after editing config or restarting the server.

## Files worth reading first

1. `docs/superpowers/specs/2026-05-14-cadence-daily-planner-design.md` — the spec
2. `docs/superpowers/plans/2026-05-14-cadence-daily-planner.md` — the implementation plan (work order, file-by-file code)
3. `packages/server/src/patterns/README.md` — the learning loop
4. `packages/server/seed/README.md` — what the seed should look like
5. `packages/skill/CADENCE-CLAUDE.md` — proactive behavior
6. `packages/server/src/tools/start_day.ts` — open the stub to see the contract shape

## How to test as you go

```bash
cd packages/server
pnpm test                              # run vitest (no tests yet — you write them)
pnpm typecheck                         # type errors
pnpm build && cd ../.. && bash scripts/install.sh   # full re-install
```

After implementing a tool, restart Claude Desktop to pick up the rebuilt
server, then call the tool through a chat or via `/checkin`, `/plan-today`,
etc.
