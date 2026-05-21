# Cadence Skill

The Cadence Claude skill — slash commands + a global CLAUDE.md snippet for
proactive behavior. Talks to the Cadence MCP server via `cadence_*` tools.

## Install

This file is installed for you by the top-level `scripts/install.sh`. To
install only the CLAUDE.md snippet (without re-registering the MCP server),
run `install.sh` in this directory.

## Files

- `SKILL.md` — skill metadata
- `CADENCE-CLAUDE.md` — proactive behavior, injected into `~/.claude/CLAUDE.md`
- `commands/` — slash command definitions
- `install.sh` / `uninstall.sh` — snippet injection / removal

## Iterating

The most useful files to edit during the hackathon:

1. `CADENCE-CLAUDE.md` — when the agent is too noisy or missing prompts
2. `commands/cadence-plan-today.md` — the flow most worth tuning by observation
3. `commands/cadence-wrap-up.md` — same

After editing, restart Claude Desktop / Claude Code to pick up changes.
