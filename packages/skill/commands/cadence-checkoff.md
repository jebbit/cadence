---
description: Cadence — mark a planned task done by fuzzy match
argument-hint: <task text>
allowed-tools: mcp__cadence__*
---

Mark a planned task done by fuzzy match against the user's words.

The user's text is: $ARGUMENTS

1. Call `cadence_get_today`. Look at `tasks` with `status='planned'` or `status='in_progress'`.
2. Find the single closest match to the text above by substring/conceptual match.
   - If multiple candidates with similar fit: list the top 3 and ask the user to pick.
   - If none: say so. Offer to add the work as a new task with `cadence_add_task`.
3. Once a match is confirmed, call `cadence_check_off` with `task_id`. Ask for `size_actual`
   if the user volunteered effort information ("that was easy" → 'xs', "took forever" → 'l');
   otherwise omit.
4. Confirm tersely: "Marked '{text}' done."
