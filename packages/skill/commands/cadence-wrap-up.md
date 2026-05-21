---
description: Cadence — interactive end-of-day reflection and wrap-up
allowed-tools: mcp__cadence__*
---

Interactive end-of-day flow.

1. Call `cadence_get_progress` to see what's still planned/in_progress.
2. For each non-done task, ask: "carry to tomorrow, drop, or actually done?"
   - "actually done" → `cadence_check_off` (or `cadence_confirm_completed` if a date is given)
   - "carry" → `cadence_carry_over` with a one-line reason
   - "drop" → `cadence_drop_task` with a one-line reason
3. Ask: "Anything to capture about how the day went?" Use the free-text response
   as `notes` when calling `cadence_end_day`.
4. Call `cadence_end_day` with `notes` (or empty).
5. If `new_patterns_recorded` is non-empty, briefly mention how many new
   observations Cadence added — do NOT recite their contents.
