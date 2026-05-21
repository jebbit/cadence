---
name: cadence
description: Cadence personal daily planner. Use when the user runs /cadence-checkin, /cadence-checkoff, /cadence-plan-today, /cadence-wrap-up, or /cadence-setup. Cadence tracks today's plan, prior-day carryovers, possibly-forgotten completions, and a learned model of work patterns. Backed by the Cadence MCP server (tools prefixed cadence_).
---

# Cadence

Cadence is a velocity-aware daily planner that lives inside Claude Desktop and
Claude Code. State lives in a local SQLite database accessed via the
`cadence_*` MCP tools. This skill exposes five slash commands, all prefixed
`cadence-` for namespacing.

## Commands

- `/cadence-plan-today` — interactive start-of-day flow (see `commands/cadence-plan-today.md`)
- `/cadence-checkin` — short progress summary for today (see `commands/cadence-checkin.md`)
- `/cadence-checkoff <text>` — fuzzy-match a planned task and mark it done (see `commands/cadence-checkoff.md`)
- `/cadence-wrap-up` — interactive end-of-day flow (see `commands/cadence-wrap-up.md`)
- `/cadence-setup` — check external integration status and walk through setup (see `commands/cadence-setup.md`)

## Proactive behavior

If the user has run `install.sh`, a snippet has been added to
`~/.claude/CLAUDE.md` (the contents of `CADENCE-CLAUDE.md` in this directory)
that drives proactive behavior across every Claude session. The skill's slash
commands work regardless of whether the snippet is installed.
