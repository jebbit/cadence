# Seed data

`pnpm seed` populates fake history into the Cadence DB. The scaffold ships an
unimplemented stub at `seed.ts` — the builder writes the body.

## What to populate

Aim for something the pattern extractor (`src/patterns/extract.ts`) has enough
data to chew on, and that makes the demo on Thursday feel real.

Suggested shape:

- One `me` user.
- 14 days of `days` rows (yesterday backwards), each marked as started_at /
  ended_at so they look like fully-lived days.
- 4–7 task rows per day, with a realistic status mix (something like 65%
  `done`, 20% `carried`, 10% `dropped`, 5% still `planned`).
- A `category` and `size_estimate` per task, drawn from the canonical set in
  the spec (§2).
- A `taskSignals` row per task: `kind='estimate'` always, plus a
  `kind='completion'` row for done tasks and `kind='carry'` for carried ones.
- Optionally 1–2 `user_patterns` rows so the agent has something interesting
  to surface on day one.

## Reproducibility

Use a fixed pseudo-random seed so re-running the script produces the same
data. Without that, every demo run looks different and the pattern extractor
can't be tested deterministically.

A 30-line seeded PRNG is enough:

```ts
function makeRng(seed: number) {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 0xffffffff; };
}
const rng = makeRng(0xCADE);
```

## Idempotency

The script should wipe prior rows for the seed user before re-inserting, so
re-running is safe.

## Reading from fixtures

The three external-source fixtures at `packages/server/fixtures/*.json` are
realistic enough to inspire tasks. You can pick from them when generating
fake history (e.g., a few of those PRs become seeded GitHub-source tasks).

## How the agent will use this

The pattern extractor reads `task_signals` to compute patterns. A useful
test of your seed is: implement a minimal rule-based extractor, run
`pnpm seed && pnpm test patterns/`, and see whether the patterns it produces
match what you'd expect from the data shape.
