---
name: cadence
description: Cadence personal daily planner. Use when the user runs /checkin, /checkoff, /plan-today, or /wrap-up. Cadence tracks today's plan, prior-day carryovers, possibly-forgotten completions, and a learned model of work patterns. Backed by the Cadence MCP server (tools prefixed cadence_).
---

# Cadence

Cadence is a velocity-aware daily planner that lives inside Claude Desktop and
Claude Code. State lives in a local SQLite database accessed via the
`cadence_*` MCP tools. This skill exposes four slash commands.

## Commands

- `/checkin` — short progress summary for today (see `commands/checkin.md`)
- `/checkoff <text>` — fuzzy-match a planned task and mark it done (see `commands/checkoff.md`)
- `/plan-today` — interactive start-of-day flow (see `commands/plan-today.md`)
- `/wrap-up` — interactive end-of-day flow (see `commands/wrap-up.md`)

## Proactive behavior

If the user has run `install.sh`, a snippet has been added to
`~/.claude/CLAUDE.md` (the contents of `CADENCE-CLAUDE.md` in this directory)
that drives proactive behavior across every Claude session. The skill's slash
commands work regardless of whether the snippet is installed.
