---
description: Cadence — check external integration status and walk through setup
allowed-tools: mcp__cadence__*
---

Help the user configure (or verify) Cadence's external integrations.

1. Call `cadence_status`. Inspect the response.

2. For each source under `sources`:
   - If `configured: true`, report it tersely ("✓ GitHub is wired up").
   - If `configured: false`, list each item in `missing` as a bullet so the
     user knows exactly what to do next. Don't paraphrase — these strings
     are written to be copy-pasteable.

3. Show any `notes` from the response (e.g. Slack guidance).

4. Once anything was missing, offer to **verify** after the user makes
   changes: "When you've done that, ask me to run `/cadence-setup` again."

Keep the output compact. No commentary about what Cadence is — assume the
user already knows. The goal of this command is *actionability*.
