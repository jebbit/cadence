# `patterns/extract.ts` — the learning loop

This is the core piece left as builder work. Its job: given today's just-finished tasks + the user's existing patterns, return a new (or revised) set of patterns to record.

## Contract

Implement `extractPatterns({ db, userId, dayId, existingPatterns })` to return an array of `ExtractedPattern`. Each entry will be written by `end_day()` via `record_pattern`. Pass `supersedes_id` when a new pattern replaces an older one.

- Return an empty array if there isn't enough signal yet — that's a valid no-op.
- The function is called once per `end_day()` call. Idempotency is not required (a second call later in the day will just write a second observation).

## What the function has access to

Through `db`, you can query the full SQLite state — `tasks`, `task_signals`, `user_patterns`, `days`, `check_ins`. The most useful joins:

- `tasks` filtered by `userId` and `dayId` for today's tasks.
- `task_signals` filtered by `task_id IN (today's task ids)` for today's signals.
- Older days' tasks via the same shape, varying the window.
- `existingPatterns` is passed in so you don't have to re-query.

## Three approaches, roughly in increasing investment

### 1. Rule-based (fastest, smallest)

A few hand-coded heuristics. Examples:

- For each `category` with ≥ 5 completed tasks in the last 14 days, compute the completion rate. If > 80%, record a `velocity` pattern: "You consistently finish {category} tasks." If < 30%, record a `procrastination` pattern.
- For each `source`, compute the carry rate (tasks carried at least once / total). Above 50% → `procrastination` pattern keyed `source:{x}`.
- For each `size_estimate` value, compute median completions per day. Surface the largest size where completion rate stays high — that's the user's "comfortable maximum."

Pro: deterministic, easy to test, fast.
Con: rigid; doesn't generate novel insights.

### 2. LLM-extracted (Anthropic SDK)

Pass a structured summary of today's tasks + recent `task_signals` + the existing patterns to Claude, and ask for a JSON array of new pattern observations.

Pro: produces human-feeling observations and can spot patterns rule-based code would miss.
Con: needs `ANTHROPIC_API_KEY`; slower; non-deterministic — test with snapshot fixtures rather than asserting exact strings.

### 3. Hybrid (recommended if you have the time)

Run the rule-based path first to get the high-confidence quantitative patterns. Then run an LLM pass over the resulting metrics + raw recent signals to write the *observations* (the human-readable strings) and to spot cross-cutting patterns the rules missed (e.g., "your code-review tasks scheduled in the afternoon carry 3x more than morning ones").

## Testing

Add tests under `test/patterns/` that:

1. Set up a small simulated history via a helper that inserts rows directly.
2. Call `extractPatterns({ db, userId, dayId, existingPatterns: [] })`.
3. Assert the returned `pattern_key` set matches what you expect.

Don't assert exact `observation` strings if you're using an LLM — assert structure and the presence of expected keys.

## Where this gets called

`end_day()` in `src/tools/end_day.ts` calls this function and persists the results. You shouldn't need to modify `end_day.ts` unless you want to change the contract; you only need to implement the body of `extractPatterns`.

## Where the seeded data comes from

`packages/server/seed/seed.ts` is the seed script the builder writes (see its README). Once seeded, you have a realistic body of tasks + signals to extract patterns against.
