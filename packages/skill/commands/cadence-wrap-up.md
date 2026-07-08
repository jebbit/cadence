---
description: Cadence — interactive end-of-day reflection and wrap-up
allowed-tools: mcp__cadence__*
---

Interactive end-of-day flow.

1. Call `cadence_reconcile_evidence` first — let the sources close what they
   can. Mention any auto-completions in one line.
2. Call `cadence_get_progress`. For the remaining open tasks, ask ONE compact
   question (multi-select if several): carry, drop, or actually done?
   - done → `cadence_check_off` (infer `size_actual` from context: "took
     forever" → 'l'; otherwise omit)
   - carry → `cadence_carry_over` with a one-line reason
   - drop → `cadence_drop_task` with a one-line reason
3. Draft a one-line reflection from the day's data (completions, carries,
   anything notable) and offer it: "Reflection: '…' — keep, edit, or skip?"
   Use the accepted text as `notes`.
4. Call `cadence_end_day` with `notes` (or empty if skipped).
5. If `new_patterns_recorded` is non-empty, mention the count only.
