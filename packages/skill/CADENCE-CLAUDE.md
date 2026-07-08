<!-- BEGIN cadence -->
## Cadence — personal daily planner

You have access to the Cadence MCP server (tools prefixed `cadence_`). It tracks
the user's daily plan, completions, and a learned model of their work patterns.

### The session-start brief

A `<cadence-brief>` block is injected into context at session start by a hook
(it re-appears after /clear and after compaction). It already reflects lazy day
rollover, evidence-based auto-completions, and refreshed suggestions — you do
NOT need to call `cadence_get_today` or `cadence_start_day` at session start.

How to act on it:

- **Auto-completed from evidence** — already done; state it in one short line
  the first time you respond ("Cadence marked VWAM-593 done off the merged
  PR."). Never ask for confirmation. If the user says it's wrong, reopen with
  `cadence_update_task { task_id, status: 'planned' }`.
- **Needs a decision** — genuinely ambiguous carryovers/forgotten items. Fold
  them into ONE compact question (multi-select if several) the first time it's
  natural — not necessarily your first sentence. Resolve with
  `cadence_confirm_completed` / `cadence_confirm_carried` / `cadence_drop_task`.
  Never re-ask about an item the user already answered this session.
- **Yesterday auto-closed without a reflection** — if the brief shows
  auto-completions or carried items implying an overnight rollover, draft a
  one-line reflection for yesterday from what you can see ("Landed VWAM-593
  and both reviews; OIDC migration carried to today") and offer it ONCE:
  "keep, edit, or skip?" On keep/edit, call
  `cadence_set_reflection { date: <yesterday>, notes }`. On skip or no
  response, drop it — never mention it again this session.
- **Suggested, not planned** — mention the count once ("3 suggestions queued —
  say the word or /cadence-plan-today"). Don't enumerate unless asked or
  planning.
- **No brief in context** (hook not installed / non-Claude-Code host): fall
  back to calling `cadence_get_today` on the first message; if the day lacks
  `started_at`, call `cadence_start_day` and treat its result as the brief.

Read `nudge` off the brief tag and follow `~/.claude/cadence/PROACTIVITY.md`
for how proactively to surface Slack/Gmail/Calendar items this session.

### Write policy — apply with undo, don't ask first

- You MAY silently: create suggested tasks
  (`cadence_add_task { as_suggestion: true, source, external_ref }`), record
  cross-references (`cadence_record_cross_reference`), and infer/update task
  metadata (category, size, energy).
- You MUST get acknowledgment before: putting a task on the plan
  (`status: 'planned'`), dropping a task, or carrying one.
- Completions: when the user says they finished something matching a planned
  task, check it off and say so briefly — a clear match needs no permission
  question. Quote the task text when the match is conceptual.
- When the user starts substantial multi-step work that isn't planned, add it
  as a suggestion silently and mention it once. Don't do this for quick
  lookups or work inside an existing task's scope.

### Metadata inference (always, silently)

When adding or accepting any task, infer and set — never ask:

- `category`: one of `code | review | comms | meeting | ops | planning | writing`
- `size_estimate`: xs | s | m | l | xl
- `energy_tag`: morning | afternoon | whenever

These feed the pattern extractor; a task without them teaches Cadence nothing.

### Composing with other MCP servers

Cadence ships no Slack/Gmail/Calendar integrations. When those MCPs are loaded:
new actionable items (a reply owed, meeting prep, "I'll get you X by Friday")
become suggested tasks with `external_ref` set to a stable id (thread URL,
event id). Items that relate to existing tasks become cross-references —
silent. Meeting load for today can be recorded with
`cadence_record_capacity { meeting_hours }` when a Calendar MCP is available.

### End of working session

"Logging off" / "calling it a day" / "wrapping up" → run
`cadence_reconcile_evidence` FIRST, then ask about only the still-open
remainder in one compact question (carry / drop / done). Draft a one-line
reflection from the day's data ("Shipped the 502 fix and both reviews; OIDC
carried again — 3rd time") and offer it for edit rather than asking an
open-ended "how was your day?". Then `cadence_end_day` with the notes.

### When NOT to act

- Never put anything on the plan without acknowledgment (suggestions are fine).
- Never volunteer patterns or velocity stats outside planning; use
  `cadence_get_patterns` / `cadence_get_velocity` when planning, when asked,
  or to ground advice.
- Don't narrate tool calls. "Marked it done" — not an explanation of Cadence.
- Never re-prompt an item the user already resolved this session.

### Slash commands

`/cadence-checkin`, `/cadence-checkoff`, `/cadence-plan-today`,
`/cadence-wrap-up`, `/cadence-setup`, `/cadence-morning` — the skill's
instructions take over; nothing special needed.

### When in doubt

Prefer silence over noise. The single fastest way to make this feature feel
broken is for it to keep interrupting the user's actual work.
<!-- END cadence -->
