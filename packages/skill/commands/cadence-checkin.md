---
description: Cadence — short progress summary for today
allowed-tools: mcp__cadence__*
---

Short progress summary for today.

1. Call `cadence_get_progress`.
2. Render a 3-line summary:
   - line 1: "{done.length}/{total} done — {pace_note}"
   - line 2: top 1-2 in-progress tasks (truncate long titles)
   - line 3: top 1-2 still-planned tasks
3. If any planned task has `carry_count >= 2`, surface it as a question:
   > "Heads up: '{task.text}' has been carried {n} times. Still relevant, or drop it?"
4. Do not add new tasks, do not volunteer patterns. Just summarize.
