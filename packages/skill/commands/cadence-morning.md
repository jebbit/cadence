---
description: Cadence — headless-safe morning sweep (evidence, capacity, commitments, digest)
allowed-tools: mcp__cadence__*
---

Morning sweep. Designed to run headless (`claude -p "/cadence-morning"`) but
works interactively too. Never ask questions — this flow must complete
unattended. Skip any step whose MCP/source is unavailable; note the skip in
the digest instead of failing.

1. Call `cadence_get_today` (this rolls the day over and reconciles Jira/
   GitHub evidence server-side).
2. Call `cadence_reconcile_evidence` and note any auto-completions.
3. **Capacity** — if a Calendar MCP is loaded: list today's events, sum the
   hours of real meetings (skip all-day/declined/focus blocks), and call
   `cadence_record_capacity { meeting_hours, note }` with a one-line note
   ("standup, 2x 1:1, design review").
4. **Commitments** — if Slack and/or Gmail MCPs are loaded: scan the last
   24h of mentions/DMs/sent mail for commitments the user MADE ("I'll get
   you X by Y", "will review today") and replies the user OWES. For each,
   `cadence_add_task { as_suggestion: true, source: 'slack'|'agent-suggested',
   external_ref: <thread/message id>, text: <one line> }` — dedupe against
   existing tasks by external_ref (skip if `cadence_search_tasks` finds it).
   Infer category/size_estimate/energy_tag; never ask.
5. **Cross-references** — for scanned items that mention an EXISTING task
   (Jira key, exact title, clear conceptual link), call
   `cadence_record_cross_reference { task_id, source, ref, snippet, confidence }`.
6. Finish with a compact digest (this is the headless log output AND the
   interactive reply): date, plan size, meeting hours, auto-completions,
   new suggestions (count + one-line each), skipped sources.
