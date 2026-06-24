# Cadence — feedback round (0.6.0)

**Status:** Approved design, ready for implementation planning
**Author:** Owen Carpenter
**Date:** 2026-06-24
**Context:** Four pieces of user feedback after living with Cadence day-to-day: (1) Jira pulls should be scopable to the active sprint; (2) the day should roll over automatically at the local day boundary with no manual "end yesterday / start today" step; (3) status updates should use a "select all that apply" picker instead of free-text fuzzy matching; (4) Cadence should be more proactive about surfacing actionable items from Slack/Gmail/Calendar, tunable by the user. This design addresses all four in one backward-compatible release.

---

## 1. Goals and non-goals

### Goals

- A user-configurable toggle to filter assigned Jira issues to the active sprint, defaulting on.
- Automatic day rollover at the local day boundary — no manual `end_day`/`start_day` step — that never loses open tasks and checks connected sources for completion evidence before re-surfacing them.
- A "select all that apply" multi-select for marking tasks done / in-progress, replacing free-text fuzzy matching.
- Proactive surfacing of actionable Slack/Gmail/Calendar items, with a user-tunable proactivity level (off/low/medium/high) defaulting to medium.

### Non-goals

- **An always-on daemon.** Cadence remains a stdio MCP server that lives only during a Claude Code session. Every "automatic" or "interactive" behavior lands in either the server (DB/lifecycle/Jira/GitHub) or the agent layer (harness picker, Slack/Gmail/Calendar via other MCPs). This is the load-bearing constraint for the whole design — see §2.
- **A wall-clock midnight close.** Because the machine sleeps and no process runs between sessions, rollover is *lazy* (fires on next interaction), not timer-driven. A daemon would still need the same reconciliation logic on wake, so it buys only precision-of-timestamp for a large permanent cost.
- **Clickable in-transcript checkboxes.** Claude Code renders static Markdown; a glyph can't call back into a tool. The interactivity comes from the native multi-select picker (a harness affordance), not from clickable text.
- **Schema migration.** No new tables or columns. Rollover and reflection reuse existing columns; config keys are optional with safe defaults.

---

## 2. Architecture & the guiding constraint

Cadence is a **stdio MCP server** spawned as a child process by Claude Code for the life of a session. No daemon, no timer, no UI layer, single SQLite writer. Therefore every behavior in this design lands in exactly one of two places:

- **Server (the MCP tools):** owns the SQLite DB, the day/task lifecycle, and the Jira/GitHub integrations (it holds those credentials). Acts only when a tool is invoked.
- **Agent layer (installed `CLAUDE.md` snippet + linked `PROACTIVITY.md` + slash commands):** owns everything requiring the harness — the multi-select picker — and everything Cadence can't reach: Slack/Gmail/Calendar, which are *separate* MCP servers the agent talks to but the Cadence server cannot.

This split decides where each item lives:

| Item | Server | Agent layer |
| --- | --- | --- |
| #1 Jira active-sprint filter | ✅ JQL + config | setup toggle wording |
| #2 Lazy rollover | ✅ close/carry/open | post-rollover completion check, reflection offer |
| #3 Select-all-that-apply | — (no changes) | ✅ picker-driven commands |
| #4 Proactive pulls | echoes prefs only | ✅ digest + nudges |

**Call cadence of the server (relevant to #2 and #4):** by default the agent calls Cadence **once per session** — `cadence_get_today` on the first user message (per the existing snippet), which may trigger `start_day`. After that it is **event-driven**, never polled: on completion mentions, new-work mentions, end-of-day signals, or slash commands. There is no background clock. Consequences:

- #2 piggybacks on the guaranteed first-message `get_today` — once per session is exactly enough to catch a day boundary.
- #4's "frequency" is **turn-gated**: it can only act on turns where the user sends a message. "High" means "scan on most turns before responding," not "scan every N minutes while away." This ceiling is inherent to the no-daemon constraint and is made explicit to the user in the level definitions.

---

## 3. Item #1 — Jira active-sprint filter

**Lives in:** server.

### Config

Extend `JiraConfigFile` in `user_config.ts`:

```ts
export type JiraConfigFile = {
  base_url?: string;
  email?: string;
  token?: string;
  active_sprint_only?: boolean; // new
};
```

A new accessor returns the effective value, **defaulting to `true` when unset** — matching the user's standing preference, so existing installs without the key begin filtering. Env override `CADENCE_JIRA_ACTIVE_SPRINT_ONLY` (`"1"`/`"true"` → on, `"0"`/`"false"` → off) for parity with the other Jira env vars; env wins over file, consistent with `getJiraConfig`'s field-by-field precedence.

### JQL

`get_jira_assigned.ts` currently hardcodes:

```
assignee = currentUser() AND statusCategory != Done
```

When `active_sprint_only` is on, append:

```
assignee = currentUser() AND statusCategory != Done AND sprint in openSprints()
```

### Toggle UX

`/cadence-setup` shows current state and how to flip it. To avoid tool sprawl, the existing `cadence_set_jira_credentials` tool gains an optional `active_sprint_only` field rather than introducing a new tool; conversationally, "stop filtering to the sprint" writes `active_sprint_only: false`.

### Edge case

If no sprint is active, `openSprints()` returns nothing → empty result. `cadence_status` / `doctor` Jira output should note "0 issues — is a sprint active?" so an empty pull isn't mistaken for "all done."

---

## 4. Item #2 — Lazy automatic rollover

**Lives in:** server (lifecycle + DB); agent does the post-rollover completion check and reflection offer.

### New domain module: `domain/rollover.ts`

Single exported function `reconcileRollover(ctx)`, called at the top of the lifecycle tools *before* their real work. A no-op when nothing is stale, so it is cheap to call on every relevant tool.

### Algorithm

1. `today = todayInTz(ctx.tz)`.
2. Find all day rows with `startedAt != null AND endedAt == null AND date < today` — the stale open days, oldest first.
3. For each stale day, in chronological order:
   - **Close it:** set `endedAt = nowIso()`, `reflectionNotes = null`, and run the same pattern extraction `end_day` runs. The close-and-extract body is factored out of `end_day.ts` into a shared `closeDay(ctx, dayId)` helper so rollover and manual `end_day` share one code path (no logic drift).
   - **Carry its open tasks forward:** every `planned`/`in_progress` task moves to today's day row with `carryCount + 1` and a carry reason `{ date: today, reason: "auto-carried at day rollover" }`, reusing the existing carry mechanics in `domain/tasks.ts`.
4. **Open today:** `ensureDay(ctx.userId, today)` + set `startedAt` if null.
5. Return `{ rolled: boolean, closedDays: string[], autoCarried: Task[] }`.

### Wiring

`reconcileRollover` is called at the top of `handleGetToday`, `handleStartDay`, and `handleGetProgress`. Because the snippet already calls `get_today` first thing, rollover happens before the user perceives anything.

### Cross-source completion check (agent layer, per decision)

The server's job ends at "carried these forward." `start_day`'s result already surfaces `carried_over`; auto-carried tasks land there naturally. The snippet gains a clause: when `start_day` returns auto-carried tasks, before treating them as still-open, scan connected sources for completion evidence — **Jira status, GitHub PR state, Slack/Gmail/Calendar evidence — all matching done uniformly in the agent layer** — then present **one multi-select**: "These auto-carried from {dates}; any actually done? [✓ VWAM-678 — PR merged] …". Selected → `check_off`; unselected stay carried.

Rationale for agent-side matching (vs. server doing Jira/GitHub): one code path, same engine as #4's proactive pull, simplest seam. Trade-off: if a session never opens, no completion check happens — but rollover has still carried the tasks forward safely, so nothing is lost.

### Reflection wrinkle

Auto-close writes `reflectionNotes = null` (no human at the boundary). To avoid silently dropping the most valuable end-of-day signal, the snippet adds: if `start_day` reports `closedDays` non-empty, offer **once** — "Yesterday closed automatically overnight. Want to add a quick reflection?" — and if answered, write via a new small tool `cadence_set_reflection({ date, notes })`. Decline → move on.

### Idempotency

Guarded by the `date < today AND endedAt == null` filter: once today is open and prior days are closed, step 2 returns empty and the whole call is a no-op. Multiple sessions same day → safe.

### Behavioral shift (accepted)

Today an untouched task on a prior day surfaces as a `forgotten_check_off` (a nag). After this change those tasks auto-carry with a fresh reason and surface as `carried_over` (the cleaner flow). The forgotten-check-off path still exists for genuinely orphaned tasks — e.g. a day that was *never* started/opened, so rollover's `startedAt != null` filter doesn't touch it.

---

## 5. Item #3 — "Select all that apply" status updates

**Lives in:** entirely the agent/slash-command layer. **Zero server changes** — the multi-select picker is a harness affordance the server can't render, and `check_off`/`update_task` already exist to do the writes.

### Interaction

When the user wants to update task status, the agent renders the current board and drives the native multi-select picker (the same checkbox UI the user toggles through), then batches the resulting tool calls.

Two commands get this treatment:

- **`/cadence-checkoff`** — pops a multi-select of `planned`/`in_progress` tasks: "Which are done?" Each selected → `cadence_check_off`. (Replaces today's free-text fuzzy match.)
- **`/cadence-checkin`** — after the summary, optionally offers the picker to move tasks `planned → in_progress` or `→ done` in one pass.

### Board rendering

A consistent checkbox view the commands share — done `- [x]`, in-progress `- [~]`, planned `- [ ]`, grouped by status. This is static Markdown; the interactivity comes from the picker that follows, not the glyphs.

### Batching & scope

Selecting N tasks fires N independent `check_off` calls in parallel; the command summarizes ("Marked 3 done, 1 in progress"). The picker only lists today's actionable tasks (`planned`/`in_progress`) — already-done tasks aren't offered, keeping the list short.

---

## 6. Item #4 — Proactive Slack / Gmail / Calendar pulls

**Lives in:** agent layer (snippet + linked `PROACTIVITY.md`), plus a server-side `preferences` echo so the agent knows the current level. Cadence's server has no access to Slack/Gmail/Calendar. Recording uses the existing `cadence_record_cross_reference` tool.

### Setting

Stored in `~/.cadence/config.json`:

```jsonc
{
  "nudges": { "level": "medium" }   // off | low | medium | high; default medium
}
```

The server **stores and echoes** the value but never acts on it. `start_day` and `get_today` results gain a `preferences` block:

```jsonc
"preferences": {
  "nudge_level": "medium"
}
```

so the agent reads the current level every session without a separate call. Defaults to `medium` when unset. `/cadence-setup` asks ("Proactivity level? off / low / medium / high", default medium).

**Write path:** a small new tool `cadence_set_nudge_level({ level })` validates `level ∈ {off, low, medium, high}` and writes `nudges.level` to the config file (same atomic-write path as the Jira keys). `/cadence-setup` and in-session requests ("turn nudges off", "be more proactive") call it. Keeps the write surface explicit rather than relying on manual JSON edits.

### Proactivity levels (turn-gated — all act only on turns where the user messages)

Defined in a linked `PROACTIVITY.md` installed alongside the snippet (the snippet stays short and points to it):

- **`off`** — start-of-day digest only; never scan mid-session.
- **`low`** — scan only when the conversation already touches related work; no volunteered scans.
- **`medium`** (default) — start-of-day digest + scan when context suggests it + a catch-up scan when many turns have passed since the last one. Opportunistic, not every turn.
- **`high`** — lightweight scan on most turns before responding; surface genuinely new actionable items promptly. Bounded best-effort: skip if a source MCP is slow/unavailable, never block the user's actual request.

Decline-memory and "new items only" guards apply at all levels, so even `high` never re-surfaces the same item.

### Start-of-day digest (first message, after rollover)

If a Slack/Gmail/Calendar MCP is loaded, pull a ~24h window from each and bucket every item:

- **(a) completion evidence** for an auto-carried/open task → feeds the #2 rollover multi-select;
- **(b) actionable-but-untracked** ("owe a reply", "meeting needs prep");
- **(c) cross-ref to an existing task** → record via `cadence_record_cross_reference`.

Surface **one tight digest** (not a recitation), then offer to add the actionable items as tasks.

### Mid-session nudges

When a *new* actionable item surfaces during normal work (fresh @mention, just-arrived invite, an email clearly owed) and the level permits, offer **once**: "Want to add this Slack followup as a task?" Guardrails: new items only (not re-surfacing the digest); honor the existing "already declined this session → don't re-offer" rule extended to these sources; skip quick lookups / items inside an existing task's scope; "prefer silence over noise" wins ties.

### Record vs. show

Cross-references (inferences linking an external item to a task) are recorded silently via the existing tool — not user-visible state, no permission needed. Tasks are written **only** after the user says yes. Mirrors current rules.

### Honest tension

Mid-session nudges push against the snippet's "prefer silence" default. The level setting is the dial — `off` recovers today's behavior exactly. Nudges are offer-only (never auto-add), single-shot per item, and decline-bounded.

---

## 7. Consolidated config shape

```jsonc
// ~/.cadence/config.json
{
  "jira": {
    "base_url": "https://your-org.atlassian.net",
    "email": "you@example.com",
    "token": "…",
    "active_sprint_only": true       // §3, default true
  },
  "nudges": { "level": "medium" }    // §6, default medium
}
```

Surfaced back to the agent as a `preferences` block in `start_day`/`get_today`. All keys optional with safe defaults; existing config files keep working unchanged.

---

## 8. Testing

### Server unit tests (vitest, existing `test/` layout)

- **Jira sprint filter** — JQL includes `sprint in openSprints()` when on, omits when off; default-on when key absent; env override wins. (Extend `tools.test.ts` / `config.test.ts`.)
- **Lazy rollover** (`test/rollover.test.ts`, heaviest coverage — core risk area):
  - no-op when open day == today;
  - single stale day closes (endedAt set, patterns extracted) + tasks carry forward with incremented count and the auto reason;
  - multiple stale days close in chronological order;
  - never-started prior days stay as forgotten-check-offs (untouched by rollover);
  - idempotent across repeated calls same day;
  - shared `closeDay` helper yields identical results via rollover and manual `end_day`.
- **`cadence_set_reflection`** — writes notes to a past day by date; rejects unknown dates.
- **`cadence_set_nudge_level`** — writes valid levels; rejects values outside `{off, low, medium, high}`.
- **Preferences echo** — `start_day`/`get_today` include the `preferences` block reflecting config; correct defaults when unset.

### Agent-layer changes (snippet + `PROACTIVITY.md` + slash commands)

Instruction text — not unit-testable. Verified by inspection plus a manual smoke pass: fresh install → setup asks the sprint + proactivity questions → simulate a day boundary → confirm rollover + completion-check multi-select fires → confirm checkoff picker works.

---

## 9. Rollout

- Single coherent release: **0.6.0**.
- Server changes are additive and backward-compatible. **No schema migration** — no new tables/columns; rollover reads existing columns, reflection reuses `reflectionNotes`. Config keys are optional with safe defaults, so existing `config.json` files keep working.
- `CHANGELOG.md` entry + version bumps (root + server, matching the existing dual-version pattern).
- The `install-skill` step now also installs `PROACTIVITY.md` next to the snippet and ensures the snippet links to it.
