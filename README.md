# Cadence

> A velocity-aware daily planner that lives inside Claude Desktop and Claude Code.
> Learns how much you actually get done in a day, so it can plan smarter ones over time.

## What this is

A **scaffold** for a Builders Day project (May 19-21, 2026). The structure is
in place — pnpm workspace, MCP server with stdio transport, SQLite schema +
migrations, 18 registered tool stubs, fixture data, the Claude skill bundle,
the global CLAUDE.md proactive snippet, install scripts. The interesting work
— the tool handlers, the pattern extractor, the seed script, the proactive
prompt tuning — is yours to build.

See **[BUILDERS-DAY.md](./BUILDERS-DAY.md)** for the punch list.

## What ships in the scaffold

- A local MCP server (TypeScript, stdio) wired to SQLite via Drizzle
- Schema and migrations for all 7 tables (users, days, tasks, task_signals,
  check_ins, user_patterns, forgotten_suppression)
- 18 stub tool files — each registers itself with the MCP server, has its
  Zod input schema defined, and throws `not implemented` when called
- A Claude skill bundle (SKILL.md + CADENCE-CLAUDE.md + 4 slash command files)
- Auto-install scripts that build, migrate, register the MCP server in
  Claude Desktop + Claude Code configs, and inject the CLAUDE.md snippet
- Fixture JSON files representing realistic Jira/Slack/GitHub items
- Stub for the pattern extractor with a README of approaches
- Stub for the seed script with a README of what to populate

## Quickstart

If you've never set up a Node project on this machine, start with [SETUP.md](./SETUP.md).
Otherwise:

```bash
git clone <repo-url> cadence
cd cadence
bash scripts/install.sh
```

Restart Claude Desktop. Open a new chat. The MCP tools will be visible but
all of them throw `not implemented` until you build the handlers.

To uninstall: `bash scripts/uninstall.sh`

## Slash commands the skill ships

- `/plan-today` — interactive start-of-day
- `/checkin` — short progress summary
- `/checkoff <task>` — mark something done by fuzzy match
- `/wrap-up` — end-of-day reflection

These call the `cadence_*` MCP tools, which currently throw. Implement the
tools in `packages/server/src/tools/` and the commands will start working.

## What's where

- `packages/server` — the MCP server (the brain)
- `packages/skill` — the Claude skill (slash commands + CLAUDE.md snippet)
- `scripts/install.sh` — the one-command installer
- `docs/superpowers/specs/` — the design spec
- `docs/superpowers/plans/` — the implementation plan (the work order)
- `BUILDERS-DAY.md` — what's done, what's open, suggested order
