---
description: Cadence — interactive start-of-day planning flow
allowed-tools: mcp__cadence__*
---

Interactive start-of-day flow.

1. Call `cadence_start_day` (idempotent; safe even if it's been called already).
2. Walk through the response in this order:
   a. **Forgotten check-offs** — for each, ask "did you actually finish this?"
      and resolve with `cadence_confirm_completed`, `cadence_confirm_carried`,
      or `cadence_drop_task`.
   b. **Carried over** — list them; ask which to keep on today's plan vs. drop.
      Use `cadence_drop_task` for any to drop.
   c. **External suggestions** — list any items from the `external_suggestions`
      field of the response. Ask which the user wants to add. Add via
      `cadence_add_task` with `source` set appropriately.
   d. **Anything else?** — ask if the user has additional tasks for today.
      Add each via `cadence_add_task`.
3. Echo the final plan as a numbered list. Keep it tight; no commentary.
