# Cadence — personal velocity-aware daily planner

**Status:** Approved design, ready for implementation planning
**Author:** Owen Carpenter
**Date:** 2026-05-14
**Context:** Scaffolding for BlueConic Builders Day (May 19-21, 2026). Designed for a single engineer or PM to pick up Tuesday afternoon and ship a working demo by Thursday morning.

---

## 1. Pitch and scope

### One-sentence pitch

Build an agent that learns how much you actually get done in a day, so it can plan smarter ones over time.

### Why this framing

The framing matters. "AI todo list" is a crowded, uninspiring pitch. "Velocity-aware planner" reframes the project around the *learning loop*: every day's plan is informed by what got done yesterday, what carried over, what was unrealistic, and what external sources say is on the user's plate. The agent accumulates a written model of the user over time and uses it to plan smarter days. That's the demo and that's the differentiation.

### Form factor — two surfaces, one brain

The product lives entirely inside Claude Desktop and Claude Code:

```
┌─────────────────────────────┐  ┌─────────────────────────────┐
│  Claude Desktop             │  │  Claude Code (terminal)     │
│  (Cadence skill +           │  │  (Cadence skill +           │
│   CLAUDE.md auto-installed) │  │   CLAUDE.md auto-installed) │
└──────────────┬──────────────┘  └──────────────┬──────────────┘
               │ MCP stdio                       │ MCP stdio
               └────────────────┬────────────────┘
                                ▼
                ┌───────────────────────────────┐
                │   Cadence MCP Server (TS)     │
                │   - tools, patterns, db       │
                │   - stdio transport only      │
                └───────────────┬───────────────┘
                                ▼
                          ┌──────────┐
                          │  SQLite  │
                          └──────────┘
```

No web app, no separate API server, no auth. The MCP server is the brain; Claude Desktop and Claude Code are the surfaces. A global CLAUDE.md snippet makes the agent's behavior proactive without the user having to invoke commands.

### What the builder ships in 2-3 days (v1)

1. **MCP server** (TypeScript, stdio transport) with tools wired to SQLite covering the full daily lifecycle: start/end day, task CRUD, completion confirmation, velocity queries, pattern recording, and stubbed external integrations.
2. **Claude skill** (markdown) with four slash commands (`/checkin`, `/checkoff`, `/plan-today`, `/wrap-up`) and a global CLAUDE.md snippet that drives proactive behavior across every Claude session.
3. **Auto-install** that injects the CLAUDE.md snippet and registers the MCP server with Claude Desktop and Claude Code.
4. **14 days of seeded fake history** so the agent has something to learn from out of the box.

### What's NOT in v1 (documented as stretch)

- Real Jira/Slack/GitHub OAuth + API integrations (v1 ships stubs that return realistic fake data)
- Multi-user or auth
- Custom user-defined connections (Notion, Obsidian)
- Deployment beyond local
- Mobile or push notifications
- Calendar integration
- A web UI (deliberately cut; the skill IS the UI)

### What this scaffold is and isn't

The scaffold's job is to remove the blank-page problem. The MCP server, schema, migrations, tool handlers, fixtures, seed data, skill files, and install scripts all ship complete. The builder writes three specific pieces of intellectually interesting work — see §5.2 — and tunes the proactive-behavior prompt.

---

## 2. Data model

The schema is small but deliberate. T-shirt sizes instead of minute counters (more honest, easier for the agent to reason about categorically). A signals layer accumulates raw observations; a patterns layer holds the agent's own written model of the user.

### Tables

```typescript
// Drizzle schema sketch

users
  id
  name
  timezone           // critical for "today" semantics; passed to MCP at startup
  created_at

days
  id
  user_id
  date               // YYYY-MM-DD in user's tz; unique per user
  started_at         // when start_day() was called
  ended_at           // when end_day() was called; nullable
  reflection_notes   // free text the agent captured at end_day()

tasks
  id
  user_id
  day_id             // the day this task currently belongs to (mutates on carry_over)
  origin_day_id      // the day it FIRST appeared — never changes
  source             // 'user' | 'jira' | 'slack' | 'github' | 'agent-suggested'
  external_ref       // e.g. 'PROJ-123' or a PR url; nullable
  text
  size_estimate      // 'xs' | 's' | 'm' | 'l' | 'xl'  (plan-time guess)
  size_actual        // 'xs' | 's' | 'm' | 'l' | 'xl'  (set at check_off; nullable)
  category           // free-form string the AGENT assigns from task text
                     //   examples: 'code-review' | 'meeting-prep' | 'writing' |
                     //   'admin' | 'deep-work' | 'debug' | 'research' | 'comms'
  energy_tag         // 'morning' | 'afternoon' | 'whenever' — nullable; agent
                     // fills in over time as patterns emerge
  status             // 'planned' | 'in_progress' | 'done' | 'dropped' | 'carried'
  carry_count        // increments each time carry_over runs on this task
  carry_reasons      // JSON [{date, reason}]
  done_at            // nullable
  created_at

task_signals
  id
  task_id
  kind               // see below
  value              // JSON; shape depends on kind
  recorded_at

// signal kinds the agent emits during normal use:
//   'estimate'              value: { size, confidence, rationale }
//   'completion'            value: { size_actual, on_time, retroactive }
//   'carry'                 value: { reason }
//   'procrastination'       value: { carry_count, observation }
//   'pattern_inference'     value: { observation }

check_ins
  id
  user_id
  day_id
  kind               // 'checkin' | 'checkoff' | 'plan' | 'wrap'
  prompt             // what the user said (or null for agent-initiated)
  response           // what the agent said
  created_at

user_patterns
  id
  user_id
  pattern_key        // composite key the agent invents
                     //   'category:code-review'
                     //   'source:jira'
                     //   'category:writing,size:l'
                     //   'tag:debug,carried>=2'
  pattern_kind       // 'velocity' | 'estimate_bias' | 'procrastination' | 'energy'
  sample_size        // how many tasks support this pattern
  observation        // human-readable string the agent wrote, e.g.
                     //   "Code reviews you size as 'm' usually finish same day"
                     //   "Jira tickets tagged 'debug' carry 2.3x more than average"
                     //   "Writing tasks rarely get done after lunch"
  confidence         // 0.0 – 1.0, the agent's own assessment
  computed_at
  superseded_at      // when a newer pattern replaces this one; nullable
```

### Design choices to note

- **`origin_day_id` vs `day_id`.** `day_id` is where the task lives *now*; `origin_day_id` is where it was born. Lets the agent say "this has been on your plate for 4 days" without a separate history table.
- **T-shirt sizes, not minutes.** Users won't log minutes honestly and false precision pollutes the learning loop. Five buckets — xs/s/m/l/xl — are coarse enough to be honest and fine enough to power useful patterns.
- **`category` is free-form, not a hard enum.** The agent invents/reuses category strings. Constraining to an enum forces premature taxonomy. The pattern extractor can group similar strings during analysis if needed.
- **`user_patterns` holds the agent's own observations, written in its own words.** The server doesn't do ML. The agent writes patterns via `record_pattern`; the agent reads them back via `get_patterns`. This keeps the intelligence in the prompt + LLM where the builder can iterate on it during the hackathon.
- **No `velocity_snapshots` table.** With raw `tasks` + `task_signals` + `user_patterns`, anything else can be recomputed. Avoids a denormalization layer that would need to stay in sync.

### What the agent can derive

These are queries the agent runs against the schema, not stored columns:

- Average tasks completed per day, by window
- Carry-over rate (% of planned tasks that get carried)
- Estimate accuracy (size_actual vs size_estimate, by category or source)
- Overcommit detection ("you typically finish 4 things; you have 7 planned")
- Source-specific calibration ("Jira tasks tend to size up by one bucket vs your estimate")
- Procrastination signals (tasks with `carry_count >= 3`, often in the same category)

---

## 3. MCP server — tool surface

Tool names matter because the agent's prompt is built around them. The surface is split into five groups: day lifecycle, task CRUD, queries, external stubs, and pattern surface.

### 3.1 Day lifecycle

```typescript
start_day(input: { date?: string }): {
  date: string;
  carried_over: Task[];
  forgotten_check_offs: Task[];     // see §3.2
  external_suggestions: Task[];     // pulled from stub integrations; not committed
  user_patterns: Pattern[];         // top 5 relevant patterns the agent should know
  yesterday_summary: string;        // short text for the conversational opener
}
// The agent uses this output to PROPOSE a plan. Nothing is committed until add_task is called.

end_day(input: { notes?: string }): {
  date: string;
  completed: Task[];
  incomplete: Task[];
  new_patterns_recorded: Pattern[]; // patterns the extractor produced from today
}
```

### 3.2 The `carried_over` vs `forgotten_check_offs` split

Both arrays contain tasks with `status='planned'` whose `day_id` is a prior day. They differ in how the user got there:

- **`carried_over`** — tasks the user (or agent on their behalf) intentionally deferred. Defined as `carry_count > 0` AND `carry_reasons` contains an entry recorded in the last 2 days.
- **`forgotten_check_offs`** — tasks that have been silently lingering. Defined as `status='planned'` from a prior day AND **either** `carry_count === 0` (never intentionally carried) **or** `origin_day_id` is more than N days old (default N=2) with no recent carry reason.

They're returned separately so the agent's prompt can treat them differently. Carried tasks get a "want to review them now or later?" treatment; forgotten tasks get a "did you actually finish this?" treatment. A task appears in exactly one array, never both — the heuristic is mutually exclusive.

### 3.3 Task CRUD

```typescript
add_task(input: {
  text: string;
  source?: 'user' | 'jira' | 'slack' | 'github' | 'agent-suggested';
  external_ref?: string;
  size_estimate?: 'xs' | 's' | 'm' | 'l' | 'xl';
  category?: string;
  energy_tag?: 'morning' | 'afternoon' | 'whenever';
}): Task

check_off(input: {
  task_id: string;
  size_actual?: 'xs' | 's' | 'm' | 'l' | 'xl';
  note?: string;
}): Task

carry_over(input: {
  task_id: string;
  reason: string;        // required — the most valuable signal we collect
}): Task

drop_task(input: { task_id: string; reason: string }): Task

update_task(input: {
  task_id: string;
  text?: string;
  size_estimate?: ...;
  category?: ...;
  energy_tag?: ...;
}): Task

confirm_completed(input: {
  task_id: string;
  size_actual?: 'xs' | 's' | 'm' | 'l' | 'xl';
  completed_on?: string;  // YYYY-MM-DD; best-effort backdate; nullable
}): Task
// Sets status='done', done_at=completed_on or null.
// Emits a 'completion' signal with retroactive: true so the pattern extractor
// knows not to use it for timing inferences.

confirm_carried(input: { task_id: string; reason: string }): Task
// Same as carry_over but the signal payload includes
// { triggered_by: 'forgotten_check_off_prompt' } so the agent learns whether
// the user systematically forgets vs. genuinely defers.
```

### 3.4 Queries

```typescript
get_today(): { day: Day; tasks: Task[] }

get_progress(): {                    // for /checkin "how am I doing"
  day: Day;
  done: Task[];
  in_progress: Task[];
  planned: Task[];
  pace_note: string;                 // "on track" / "running behind" — server heuristic
}

get_velocity(input: {
  window_days?: number;              // default 14
  group_by?: 'category' | 'source' | 'size' | null;
}): {
  totals: { planned, done, carried, dropped };
  by_group?: Record<string, { planned, done, carried }>;
  patterns: Pattern[];               // currently-valid patterns the agent should cite
}

search_tasks(input: {
  query?: string;
  status?: ...;
  source?: ...;
  category?: ...;
  carried_at_least?: number;
}): Task[]
```

### 3.5 External stubs

All three return realistic fake data from `fixtures/*.json`. Builder can swap in real APIs as stretch goals.

```typescript
get_jira_assigned(): ExternalItem[]
// [{ key: 'PROJ-123', title: '...', priority, status }, ...]

get_slack_followups(): ExternalItem[]
// [{ thread_url, channel, snippet, sender, age_hours }, ...]

get_github_review_requests(): ExternalItem[]
// [{ repo, pr_number, title, author, age_hours, url }, ...]
```

### 3.6 Pattern surface

```typescript
record_pattern(input: {
  pattern_key: string;
  pattern_kind: 'velocity' | 'estimate_bias' | 'procrastination' | 'energy';
  observation: string;          // human-readable; the agent's own words
  confidence: number;           // 0..1
  sample_size: number;
  supersedes_id?: string;
}): Pattern

get_patterns(input: {
  kind?: 'velocity' | 'estimate_bias' | 'procrastination' | 'energy';
  min_confidence?: number;
  limit?: number;
}): Pattern[]
```

### 3.7 Transport

**Stdio only.** The server is launched on-demand by Claude Desktop / Claude Code via their MCP config — the user never manually starts a server. No HTTP, no port management, no background daemon.

### 3.8 Server-side safety rules

Two rules enforced by the server, independent of what the prompt says. They pair with the prompt-level rules in §4.2 — the prompt asks Claude to behave correctly; the server makes incorrect behavior harmless.

- **`start_day` is idempotent per local day.** Calling it more than once for the same `date` is a no-op for side effects: the `days` row is created on the first call only, no duplicate pattern computations are kicked off, no duplicate `check_ins` row is recorded. Subsequent calls return the same `carried_over` / `forgotten_check_offs` / `external_suggestions` / `user_patterns` / `yesterday_summary` payload as the first call. The "first message of session" heuristic in the CLAUDE.md snippet (§4.2) trusts the LLM to call it correctly; this server-side guard makes Claude misjudging harmless.
- **`forgotten_check_offs` won't re-emit within 6 hours.** Once the server returns a task in `forgotten_check_offs`, it's suppressed from subsequent `start_day` calls for 6 hours unless its status changes (e.g., it gets confirmed, carried, or dropped). Belt and suspenders against the agent re-prompting in the same day.

---

## 4. Agent integration

Two layers: an explicit surface (slash commands in the skill) and an ambient surface (a global CLAUDE.md snippet that drives proactive behavior). They're deliberately independent. A user who only wants explicit commands gets them via the skill; a user who wants ambient behavior opts in via the install script.

### 4.1 What each surface owns

- **Slash commands (skill, explicit):** `/checkin`, `/checkoff <text>`, `/plan-today`, `/wrap-up`. The user asks Cadence to do something.
- **Proactive behavior (global CLAUDE.md, implicit):** Claude initiates Cadence calls because the user said or did something that warrants it. The user opts in once via `install.sh`; behavior then runs across every Claude Code and Claude Desktop session.

### 4.2 The CLAUDE.md snippet

This is the file `install.sh` injects between markers in `~/.claude/CLAUDE.md`. It's the starting point — the builder will iterate during the hackathon, but this is what ships.

```markdown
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
```

### 4.3 Snippet design notes

Three rules in the snippet that are load-bearing:

- **"One cheap read" gate.** The first-message check is `cadence_get_today` (read-only, idempotent), not `cadence_start_day` (writes a `days` row, kicks off pattern computation). Splitting the check from the action is what makes this safe to run on every first message.
- **"Don't narrate Cadence operations."** The single most important rule for making the agent feel polished. Junior agents announce every tool call; senior agents just do the thing. Early sessions during the hackathon will be too chatty — this rule gives the builder something concrete to tighten against.
- **"Never re-prompt the same forgotten task in the same session."** Without this, a user who says "not yet" and then mentions completing something else 20 minutes later will get re-asked about the forgotten task. Maddening; easy to get wrong.

### 4.4 Install script — CLAUDE.md injection

`packages/skill/install.sh` is idempotent. Approach:

```bash
#!/usr/bin/env bash
set -euo pipefail

TARGET="${HOME}/.claude/CLAUDE.md"
SOURCE="$(dirname "$0")/CADENCE-CLAUDE.md"
BEGIN="<!-- BEGIN cadence -->"
END="<!-- END cadence -->"

mkdir -p "$(dirname "$TARGET")"
touch "$TARGET"

if grep -qF "$BEGIN" "$TARGET"; then
  # Replace the block between markers
  awk -v begin="$BEGIN" -v end="$END" -v src="$SOURCE" '
    $0 == begin { print; while ((getline line < src) > 0) print line; skip=1; next }
    $0 == end   { skip=0; next }
    !skip
  ' "$TARGET" > "$TARGET.tmp" && mv "$TARGET.tmp" "$TARGET"
  echo "Cadence: updated existing block in $TARGET"
else
  printf "\n" >> "$TARGET"
  cat "$SOURCE" >> "$TARGET"
  echo "Cadence: appended block to $TARGET"
fi

echo "Done. Restart Claude Code / Claude Desktop to pick up the change."
```

`uninstall.sh` removes the block between the markers. Both are safe to re-run.

### 4.5 MCP server registration

The top-level `scripts/install.sh` (separate from the skill's install script) registers the MCP server in Claude Desktop and Claude Code configs.

- **Claude Desktop config (macOS):** `~/Library/Application Support/Claude/claude_desktop_config.json`
- **Claude Code config:** `~/.claude/mcp.json`

The server is registered between marker lines so the entry can be cleanly updated/removed:

```jsonc
// BEGIN cadence
"cadence": {
  "command": "node",
  "args": ["/absolute/path/to/cadence/packages/server/dist/index.js"],
  "env": { "CADENCE_DB_PATH": "/Users/.../.cadence/cadence.db" }
}
// END cadence
```

The script detects existing markers and replaces the entry; otherwise it merges into the `mcpServers` object. Linux paths are detected and adjusted; Windows users are directed to WSL2.

### 4.6 Skill bundle

```
packages/skill/
  SKILL.md                       # skill metadata + index of slash commands
  CADENCE-CLAUDE.md              # the snippet from §4.2
  commands/
    checkin.md                   # /checkin — short progress summary
    checkoff.md                  # /checkoff <text> — fuzzy-match + mark done
    plan-today.md                # /plan-today — interactive start_day flow
    wrap-up.md                   # /wrap-up — interactive end_day flow
  install.sh                     # CLAUDE.md injection only
  uninstall.sh
  README.md
```

Each command file is a short instruction document — "use `cadence_get_progress`, summarize in 3 lines, surface any task carried 2+ times as a question." Plain markdown. The builder's prompt-tuning work is concentrated in these files and in `CADENCE-CLAUDE.md`.

---

## 5. Repository layout and scaffold deliverables

### 5.1 Tree

```
cadence/
├── README.md                              # the pitch + 5-min quickstart
├── SETUP.md                               # from-zero machine setup (Node, pnpm, etc.)
├── TROUBLESHOOTING.md                     # predictable failure modes
├── BUILDERS-DAY.md                        # what's done, what's open, suggested order
├── package.json                           # workspaces root
├── pnpm-workspace.yaml
├── tsconfig.base.json
├── .gitignore
├── .env.example                           # ANTHROPIC_API_KEY, CADENCE_DB_PATH
│
├── packages/
│   ├── server/                            # the MCP server
│   │   ├── package.json
│   │   ├── tsconfig.json
│   │   ├── drizzle.config.ts
│   │   ├── src/
│   │   │   ├── index.ts                   # stdio MCP server bootstrap (DONE)
│   │   │   ├── db/
│   │   │   │   ├── schema.ts              # Drizzle schema (DONE)
│   │   │   │   ├── client.ts              # SQLite client + migrations (DONE)
│   │   │   │   └── migrations/            # generated, committed
│   │   │   ├── tools/
│   │   │   │   ├── index.ts               # registry (DONE)
│   │   │   │   ├── start_day.ts           # PARTIAL — forgotten_check_offs TODO
│   │   │   │   ├── end_day.ts             # STUB — calls extract; extract is empty
│   │   │   │   ├── get_today.ts           # DONE
│   │   │   │   ├── add_task.ts            # DONE
│   │   │   │   ├── check_off.ts           # DONE
│   │   │   │   ├── carry_over.ts          # DONE
│   │   │   │   ├── drop_task.ts           # DONE
│   │   │   │   ├── update_task.ts         # DONE
│   │   │   │   ├── confirm_completed.ts   # DONE
│   │   │   │   ├── confirm_carried.ts     # DONE
│   │   │   │   ├── get_progress.ts        # DONE
│   │   │   │   ├── get_velocity.ts        # PARTIAL — totals only, no patterns
│   │   │   │   ├── search_tasks.ts        # DONE
│   │   │   │   ├── record_pattern.ts      # DONE
│   │   │   │   ├── get_patterns.ts        # DONE
│   │   │   │   ├── get_jira_assigned.ts   # DONE (reads fixtures)
│   │   │   │   ├── get_slack_followups.ts # DONE (reads fixtures)
│   │   │   │   └── get_github_review_requests.ts  # DONE (reads fixtures)
│   │   │   ├── patterns/
│   │   │   │   ├── extract.ts             # STUB — the most interesting open work
│   │   │   │   └── README.md              # job description + approach options
│   │   │   ├── domain/
│   │   │   │   ├── tasks.ts               # pure functions over tasks (DONE)
│   │   │   │   ├── days.ts                # day boundaries, tz handling (DONE)
│   │   │   │   └── signals.ts             # signal recording helpers (DONE)
│   │   │   └── lib/
│   │   │       ├── time.ts                # DateTime, timezone helpers
│   │   │       └── ids.ts                 # ulid generator
│   │   ├── fixtures/
│   │   │   ├── external-jira.json
│   │   │   ├── external-slack.json
│   │   │   └── external-github.json
│   │   ├── seed/
│   │   │   ├── seed.ts                    # 14 days of fake history (DONE)
│   │   │   └── README.md
│   │   └── test/
│   │       ├── tools.test.ts              # contract tests per tool
│   │       └── helpers.ts
│   │
│   └── skill/                             # the Claude skill bundle
│       ├── SKILL.md
│       ├── CADENCE-CLAUDE.md              # (DONE)
│       ├── commands/
│       │   ├── checkin.md                 # (DONE)
│       │   ├── checkoff.md                # (DONE)
│       │   ├── plan-today.md              # (DONE)
│       │   └── wrap-up.md                 # (DONE)
│       ├── install.sh                     # (DONE)
│       ├── uninstall.sh                   # (DONE)
│       └── README.md
│
└── scripts/
    ├── install.sh                         # top-level: builds server, installs skill,
    │                                      # registers MCP config
    └── uninstall.sh
```

### 5.2 What "DONE / PARTIAL / STUB" means

Three states explicitly marked in BUILDERS-DAY.md so the builder knows what to focus on:

- **DONE.** Code compiles, registers with MCP, has a passing test, ships realistic behavior. Builder can ignore unless they want to extend.
- **PARTIAL.** File exists, types are right, basic happy path works, but `// TODO(builder):` blocks mark the interesting work. Skipped tests describe the missing behavior.
- **STUB.** Placeholder with signatures + `throw new Error('not implemented')`. A sibling `README.md` describes the module's job and suggests approaches.

### 5.3 The three things explicitly left as builder work

In priority order:

1. **`patterns/extract.ts`** — the learning loop. Given today's tasks + signals + the user's existing patterns, return a new set of patterns to write. This is the brain. The stub ships with a docstring and three suggested approaches (rule-based, LLM-extracted via the Anthropic SDK, hybrid). Roughly half a day of focused work.
2. **`start_day.forgotten_check_offs`** — the heuristic from §3.2. Schema and tool wire-up are done; the SQL query is the TODO. A small but high-leverage piece — this is the moment that makes the agent feel observant on Thursday.
3. **`end_day` pattern-write step** — calls `patterns/extract` and writes results via `record_pattern`. Wiring is present; it does nothing until `extract` is implemented.

Everything else — schema, migrations, all other tool handlers, signal recording, fixture data, seed script, skill files, install scripts, MCP registration — is done. The builder doesn't write boilerplate.

### 5.4 The install flow

`scripts/install.sh` is one command the user runs. In order:

1. Verifies Node 20+ and pnpm 9+.
2. Runs `pnpm install` from the root.
3. Builds the server (`pnpm --filter server build`).
4. Runs migrations against `~/.cadence/cadence.db` (default; overridable via `CADENCE_DB_PATH`).
5. Runs the seed script unless `--no-seed` was passed.
6. Calls `packages/skill/install.sh` to inject the CLAUDE.md snippet.
7. Edits Claude Desktop and Claude Code MCP configs idempotently between markers.
8. Prints: *"Restart Claude Desktop and any open `claude` sessions. Then try `/plan-today` to start, or just open a new session and Cadence will greet you."*

`uninstall.sh` reverses everything: CLAUDE.md block, MCP config blocks, optionally the DB file (asks first).

The script is macOS-first because that's the team default. Linux is detected and paths adjusted. Windows users are directed to WSL2.

### 5.5 SETUP.md — the from-zero document

Audience: a teammate who has never set up a Node project on this machine before. macOS-first; Linux notes; Windows points to WSL2.

```markdown
# Setup

If you've never set up a Node project on this machine before, start here.
If you have Node 20+, pnpm 9+, and Git, skip ahead to README.md.

## macOS

### 1. Install Homebrew (if you don't have it)
   /bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)"

### 2. Install Git
   brew install git

### 3. Install nvm
   brew install nvm
   mkdir -p ~/.nvm
   # Add to ~/.zshrc (or ~/.bashrc):
   #   export NVM_DIR="$HOME/.nvm"
   #   [ -s "$(brew --prefix nvm)/nvm.sh" ] && \. "$(brew --prefix nvm)/nvm.sh"
   # Restart your shell.

### 4. Install Node 20
   nvm install 20
   nvm use 20
   nvm alias default 20

### 5. Install pnpm
   corepack enable
   corepack prepare pnpm@latest --activate
   # Verify: pnpm --version (should be 9.x or later)

### 6. Get an Anthropic API key
   Grab a Builders Day key from 1Password (see the builders-day skill, or
   ask in #builders-day-q22026). Put it in `.env` at the repo root:
     ANTHROPIC_API_KEY=sk-ant-...

### 7. Install Claude Desktop and/or Claude Code
   - Claude Desktop: https://claude.ai/download
   - Claude Code:    https://claude.com/claude-code

### 8. Run the project installer
   bash scripts/install.sh

## Linux (Ubuntu/Debian)

Same as macOS except:
- No Homebrew.
- sudo apt install git curl build-essential
- nvm: curl -o- https://raw.githubusercontent.com/nvm-sh/nvm/v0.39.7/install.sh | bash
- Everything from step 4 onward is identical.

## Windows

Use WSL2 with Ubuntu. Then follow the Linux instructions inside WSL.
The install script edits Claude Desktop's config under your Windows user —
see TROUBLESHOOTING.md if it can't find it.

## Verifying setup before running the installer

   node --version    # v20.x or higher
   pnpm --version    # 9.x or higher
   git --version
   echo $ANTHROPIC_API_KEY

If all four are happy, you're ready for bash scripts/install.sh.

## Uninstall

bash scripts/uninstall.sh reverses everything the install did. Node, pnpm,
and nvm stay — those are yours.
```

### 5.6 TROUBLESHOOTING.md

Covers the predictable failure modes the builder is most likely to hit during the hackathon:

- Claude Desktop doesn't see the MCP server → full quit, not just close window
- "Cannot find module" after install → did `pnpm install` actually run?
- `start_day` does nothing or wrong date → timezone misconfigured; check `TZ` env var
- Permission denied on install.sh → `chmod +x scripts/install.sh`
- pnpm version too old → `corepack prepare pnpm@latest --activate`
- MCP config not found on Linux → manual path; script prints expected location
- Stale prompts after editing CLAUDE.md → must restart Claude Desktop / Claude Code

### 5.7 BUILDERS-DAY.md

The single most important document in the scaffold. What the builder reads first.

```markdown
# Cadence — Builders Day handoff

## What this is
[2 paragraphs: the velocity-aware planner pitch, why it's interesting,
 what the demo looks like.]

## What's done
- MCP server + SQLite schema + 14 days of seeded history
- All CRUD tools + day lifecycle tools + external stubs
- Claude skill with 4 slash commands
- Auto-install for CLAUDE.md + MCP config
- The forgotten-check-off return shape (the query is the open piece)

## What you're building, in priority order
1. **patterns/extract.ts** — the learning loop. Roughly half a day.
   Read packages/server/src/patterns/README.md for approach options.
2. **Tighten the proactive-behavior prompt.** Run the agent against real
   use; watch where it's noisy or wrong; revise CADENCE-CLAUDE.md.
3. **Polish the demo path.** Use the seeded data to script a 5-minute
   walkthrough (see "Demo script" below).

## Stretch goals, rough difficulty order
- Wire one real integration (GitHub is easiest — gh CLI, no OAuth)
- Add per-project CLAUDE.md override support
- Add a cadence_explain_pattern tool ("why do you think that?")
- Build a tiny CLI (cadence today) that doesn't need Claude
- Anything you want

## Demo script suggestion
[5-step walkthrough using seeded data:
 1. Fresh Claude Desktop session. Ask anything.
 2. Claude prompts about forgotten check-offs from seeded history.
 3. Walk through carry/drop/done resolution.
 4. Ask "what have you learned about how I work?" → patterns.
 5. Add a task verbally; check it off mid-session.]

## What I'd skip
- Real OAuth for Slack/Jira (you'll lose half a day)
- Multi-user
- A web UI (deliberately cut — the skill IS the UI)

## Where things will probably break
- Timezones on first run (TZ env var or run on macOS)
- MCP config path on Linux (script adjusts but verify)
- Claude Desktop sometimes caches MCP connections; full quit if it
  doesn't pick up the new server

## Files worth reading first
1. packages/server/src/patterns/README.md   (your main task)
2. packages/server/src/tools/start_day.ts   (forgotten_check_offs TODO)
3. packages/skill/CADENCE-CLAUDE.md         (proactive behavior)
4. packages/server/seed/seed.ts             (what your patterns will see)
```

### 5.8 The 10-minute success test

The success criterion for the scaffold itself: a clone, `bash scripts/install.sh`, restart Claude Desktop, open a chat. The user gets a message like:

> Morning. You have 3 carryovers from yesterday and 2 things from Jira waiting. Want to plan or just dive in?

— all driven by seeded data, no real integrations, no builder code written. That moment removes the blank-page problem on Tuesday afternoon. The builder's first reaction is "okay, what would make this *smarter*?" instead of "okay, how do I make this run?"

---

## 6. Open questions deferred to implementation

Things the design deliberately doesn't pin down because the builder should decide based on what they hit:

- **Exact heuristic for `pace_note` in `get_progress`.** Likely a function of size-weighted completion fraction vs. time of day, but the formula is the builder's call.
- **Whether `patterns/extract.ts` uses rule-based, LLM-based, or hybrid extraction.** The README in that directory lists trade-offs. Builder picks based on remaining time.
- **Whether `add_task` should accept multiple tasks in one call.** Convenience vs. tool-surface bloat. The builder can extend if they find themselves frequently bundling.
- **Pattern superseding logic.** Whether the agent or a server-side rule decides when a new pattern overrides an old one. Default: agent passes `supersedes_id` when it explicitly wants to replace.

---

## 7. Out of scope (explicit non-goals)

These are not "later" — they are non-goals for v1, recorded so the builder doesn't drift:

- Real authentication, multi-user, or shared planning
- Cloud deployment of any kind
- Calendar integration
- Real-time notifications or push
- A web UI of any form
- Real Jira/Slack/GitHub APIs (stubs only in v1)
- Mobile support
- Any persistence beyond local SQLite
