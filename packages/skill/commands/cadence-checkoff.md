---
description: Cadence — mark tasks done with a select-all-that-apply picker
argument-hint: (optional) <task text>
allowed-tools: mcp__cadence__*
---

Mark one or more tasks done using a multi-select picker.

1. Call `cadence_get_today`. Collect `tasks` with `status='planned'` or `status='in_progress'`.
2. If `$ARGUMENTS` is non-empty and matches exactly one task, you may check that one off directly.
   Otherwise, present a **multi-select** ("select all that apply") listing each actionable task as a
   toggleable option — label each with its text (truncate long titles) and note in-progress ones.
   Ask: "Which of these are done?"
3. For every task the user selects, call `cadence_check_off` with its `task_id`. These calls are
   independent — issue them together. If the user volunteered effort ("that was quick" → 'xs',
   "took forever" → 'l'), pass `size_actual`; otherwise omit.
4. Confirm tersely with a count: "Marked 3 done." If nothing was selected, say so and stop.
