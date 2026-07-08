# Cadence 0.7.0 — Event-Driven Design

**Date:** 2026-07-08
**Status:** Agreed (conversation w/ Owen, 2026-07-08)

## The problem

Owen's verdict on 0.6.0: "real possibilities of being useful, but too much friction.
It needs almost as much manual input as a common todo list, Claude doesn't
call/update/automate it as much as I'd like, and it gets in the way of normal
workflows too much."

Root cause: Cadence's automation is **model-politeness-driven**. Everything —
starting the day, noticing completions, resolving carryovers — depends on the
session model voluntarily following a CLAUDE.md snippet, and every write is
gated on user confirmation. That yields three failure modes:

1. **Manual-input parity with a todo list.** Confirm-first on every state change
   means the human is in the loop constantly (forgotten check-off interrogation,
   carryover review, end-of-day walkthrough).
2. **Under-triggering.** Prompt-based proactivity reliably under-fires: the model
   gets absorbed in the coding task and never thinks about Cadence again.
3. **Ceremony.** When the snippet *does* fire, it front-loads questions before
   the user has done any work.

Secondary finding: the learning loop is real code
(`packages/server/src/patterns/extract.ts` — category completion rates, source
carry rates, estimate bias, min-sample gates, superseding) but **starved**:

- **Input starvation:** two of three heuristics need `category` /
  `size_estimate` / `size_actual`; nothing in the skill prompts ever sets them.
  Only source-carry-rate gets real data.
- **Output starvation:** patterns surface only via `get_patterns` /
  `get_velocity`, and the doctrine says "never volunteer patterns" — so nobody
  ever sees them.
- (Trigger is OK: extraction runs at `end_day` AND at lazy rollover via
  `closeDay`.)

## The design

Three moves, shipped as three phases. Each phase is independently shippable.

### Phase 1 — Event-driven foundation (hooks + auto-apply)

**Demote the model from operator to narrator.**

- **`cadence-mcp brief`** — a CLI command that does the whole start-of-day
  lifecycle deterministically (rollover → evidence reconciliation → suggestion
  materialization → start_day) and prints a compact context block. A
  **SessionStart hook** (installed into `~/.claude/settings.json` by
  `install-skill`) runs it on `startup|clear|compact`, so every session begins
  with the plan already in context. Zero model discretion, zero politeness.
- **Evidence reconciliation** — server-side auto-check-off. For open tasks with
  `source='jira'` + `external_ref`, batch-query Jira; statusCategory Done ⇒
  mark done. For `source='github'` PR refs, `gh pr view` ⇒ merged/closed ⇒
  done. Every auto-completion records a `completion` signal with
  `{auto: true, evidence_source, evidence_ref, evidence_summary}` — full
  provenance, so a wrong call is inspectable and reversible.
- **Apply-with-undo replaces confirm-first.** New task status **`suggested`**:
  external suggestions are materialized as real rows (deduped by
  `external_ref`), and the agent may add suggested tasks silently mid-session.
  Suggested tasks don't count in velocity and don't carry. Accepting =
  `update_task {status:'planned'}`; the same field reopens a wrong
  auto-completion (`done → planned`, clears `done_at`). The snippet rule
  changes from "never add a task the user hasn't acknowledged" to "never
  *plan* a task without acknowledgment; suggesting is silent."
- **Snippet rewrite.** The CLAUDE.md snippet stops instructing "call
  `cadence_get_today` first" and instead explains how to act on the injected
  brief. Start-of-day interrogations collapse into: one optional multi-select
  for genuinely ambiguous items; auto-completions mentioned in one line.

Failure-mode tradeoff (accepted): auto-check-off will occasionally mark
something done that isn't (PR merged, work not actually finished). A wrong
check-off with an audit trail is a much cheaper failure than the tool feeling
like a nag.

### Phase 2 — Feed the learning

- **Metadata inference at add time.** The agent always infers `category` (fixed
  vocabulary: `code | review | comms | meeting | ops | planning | writing`),
  `size_estimate`, and `energy_tag` from the task text / Jira issue — never
  asks. Server defaults categories for materialized suggestions (github →
  `review`, jira → `code`).
- **Throughput heuristic.** New extractor rule: median tasks-done per active
  day over the window ⇒ `daily:throughput` velocity pattern. Same math is
  computed directly by the brief for a deterministic overload warning
  ("7 planned; you typically finish ~4").
- **Patterns consumed at planning.** `/cadence-plan-today` reads
  `get_velocity` and shapes the plan with it — the one sanctioned moment for
  volunteering stats.

### Phase 3 — Calendar capacity + morning routine

- **Capacity on `days`.** New columns `meeting_hours` + `capacity_note`, new
  tool `cadence_record_capacity`. The brief shows meeting load; heavy meeting
  days sharpen the overload warning. Cadence still ships **no** calendar
  integration — the agent (or morning routine) computes hours from a Calendar
  MCP and writes the number.
- **`/cadence-morning`** — a headless-runnable command that does the full
  sweep: evidence, capacity from Calendar, commitments from Slack/Gmail
  ("I'll get you X by Thursday" → suggested task with the thread as
  `external_ref`), cross-references, digest. Scheduled via cron/launchd
  running `claude -p "/cadence-morning"` (documented in SETUP.md; no
  install-routine CLI yet — platform matrix isn't worth it at this stage).
  Degrades gracefully when connector MCPs aren't available headless.
- **Reflection auto-draft.** Wrap-up and rollover-reflection flows draft the
  one-liner from the day's data (done/carried counts, notable completions)
  and offer it for edit, instead of asking an open question.

## Explicitly out of scope (future work)

- PostToolUse/Stop capture hooks (noticing commits mid-session). Session-start
  + wrap-up evidence reconciliation covers most of the value.
- `cadence-mcp install-routine` (launchd/cron writer).
- LLM-based pattern extraction (hybrid approach in patterns/README.md).
- Shipping first-party Slack/Gmail/Calendar integrations — composition via
  MCPs remains the design.

## Invariants preserved

- Single-user, local SQLite, no network required for core flows.
- `brief` must never break session start: any error ⇒ exit 0, silent.
- Network calls in the start path are hard-timeboxed (~2.5s per source).
- "Prefer silence over noise" still governs the snippet.
