# Cadence proactivity levels

The Cadence `start_day` / `get_today` result includes `preferences.nudge_level`
(`off` | `low` | `medium` | `high`, default `medium`). Read it at the start of
each session and govern how aggressively you surface actionable items from
Slack / Gmail / Calendar MCPs (only when such an MCP is loaded).

All levels are **turn-gated**: you act only on turns where the user sends a
message. There is no background timer. "High" means "scan on most turns,"
not "scan every N minutes while the user is away."

Guards at every level:
- Only surface **new** actionable items — never re-surface what a prior digest
  or nudge already covered this session.
- If the user declined adding an item this session, do not re-offer it.
- Skip quick lookups and anything inside an existing task's scope.
- Best-effort: if a source MCP is slow or unavailable, skip it; never block the
  user's actual request.
- "Prefer silence over noise" wins ties.

## off
Start-of-day digest only. Never scan mid-session.

## low
Scan only when the conversation already touches related work. No volunteered
scans.

## medium (default)
Start-of-day digest + scan when context suggests it + a catch-up scan when many
turns have passed since the last one. Opportunistic, not every turn.

## high
Lightweight scan on most turns before responding; surface genuinely new
actionable items promptly, subject to the guards above.

## Start-of-day digest (all levels except where noted)
On the first message of a session, the injected `<cadence-brief>` already covers
plan state. If a Slack/Gmail/Calendar MCP is loaded, pull a ~24h window from each
and bucket every item:
- completion evidence for an auto-carried/open task → feed it into the
  auto-carry "any of these actually done?" multi-select (see rollover below);
- actionable-but-untracked ("owe a reply", "meeting needs prep") → add as
  suggested tasks silently (`as_suggestion: true`) and mention the count;
- relates to an existing task → record via `cadence_record_cross_reference`
  (silent, no permission needed).
Surface ONE tight digest, not a recitation.
