---
description: Cadence — interactive start-of-day planning flow
allowed-tools: mcp__cadence__*
---

Interactive start-of-day planning flow.

1. Call `cadence_get_today`. The suggested-status tasks are today's inbox;
   planned/in_progress tasks are the current plan.
2. Call `cadence_get_velocity` (14-day window). If a `daily:throughput`
   pattern exists, use it to shape the conversation — e.g. "you typically
   land ~4/day" — and say so in one line while planning. This is the one
   flow where citing stats is welcome.
3. Present ONE multi-select of the suggested tasks: "Which of these go on
   today's plan?" Accept selections with
   `cadence_update_task { task_id, status: 'planned' }`; leave the rest
   suggested. If the user says "drop" for any, `cadence_drop_task`.
4. Ask once: "Anything else for today?" Add answers via `cadence_add_task`,
   inferring `category`, `size_estimate`, and `energy_tag` yourself — never
   ask for them.
5. If the resulting plan exceeds the user's typical throughput (or meeting
   load is heavy), say so in one line and offer to trim. Their call.
6. Echo the final plan as a numbered list. Keep it tight; no commentary.
