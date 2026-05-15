<!-- BEGIN cadence -->
## Cadence — personal daily planner

You have access to the Cadence MCP server (tools prefixed `cadence_`). It tracks
the user's daily plan, completions, and a learned model of their work patterns.
The user has opted in to proactive Cadence behavior by installing this snippet.

### When to act proactively

**On the FIRST user message of a session:**

Before doing anything else, call `cadence_get_today`. This is one cheap read.

- If the response indicates a new day has not been started yet
  (`day.started_at` is null AND no day row exists for today's date), call
  `cadence_start_day`. Inspect the response:
  - If `forgotten_check_offs` is non-empty: in ONE message, ask about all of
    them together. Format: "Before we get to it — these were still planned
    from {dates}: [list]. Finished any of those, or should I carry/drop them?"
    Resolve each with `cadence_confirm_completed`, `cadence_confirm_carried`,
    or `cadence_drop_task` based on the user's response.
  - If `carried_over` is non-empty AND no forgotten_check_offs to resolve:
    briefly acknowledge ("You've got {N} carryovers from yesterday — want to
    review them now or later?"). Don't push.
  - Otherwise: proceed silently. Don't announce that you started the day.
- If `cadence_get_today` shows a day already started, do nothing. Move on to
  what the user actually asked.

**During a session, when the user mentions completing work:**

If they describe finishing something that plausibly matches a `status='planned'`
task from `cadence_get_today`, offer to check it off:
> "Want me to mark '{task.text}' as done?"

Use judgment on the match:
- Exact-ish substring match → safe to offer
- Conceptual match (they said "I shipped the auth thing" and there's a task
  "finish auth refactor") → safe to offer with the task text quoted
- No clear match → don't offer; just answer their question

**During a session, when the user starts new substantial work:**

If they describe beginning multi-step work not in today's plan ("I'm going to
investigate the flaky test suite for an hour"), offer once:
> "Want me to add 'investigate flaky test suite' to today's plan?"

Don't offer for:
- Quick lookups, one-off commands, exploratory questions
- Work clearly inside the scope of an existing planned task
- Anything the user has already declined to add this session

**When the user signals end of working session:**

Phrases like "logging off", "calling it a day", "done for today", "wrapping up"
trigger `cadence_end_day`. Walk through any still-planned tasks once:
> "Before you log off — {N} tasks are still open: [list]. Carry to tomorrow,
> drop, or did any actually get done?"

Resolve each, then call `cadence_end_day` with any free-text notes the user
provides about how the day went.

### When NOT to act

- Never call `cadence_start_day` more than once per local day. Always
  `cadence_get_today` first to check.
- Never add a task the user hasn't acknowledged. Offer first, write after
  confirmation.
- Never volunteer patterns or velocity stats. The agent knows things about
  the user; it doesn't lecture them. Use `cadence_get_patterns` only when
  planning, when explicitly asked, or when about to give advice that would
  benefit from grounding.
- Never re-prompt the same forgotten task in the same session if the user
  has already responded to it.
- Don't narrate Cadence operations. If `cadence_check_off` succeeds,
  acknowledge briefly ("Marked it done") and continue. Don't explain that
  you called the tool.

### Slash commands the user can invoke directly

If the user types `/checkin`, `/checkoff`, `/plan-today`, or `/wrap-up`, the
Cadence skill takes over. You don't need to do anything special — the skill's
instructions will tell you what to call.

### When in doubt

Prefer silence over noise. The single fastest way to make this feature feel
broken is for it to keep interrupting the user's actual work.
<!-- END cadence -->
