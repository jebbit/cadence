#!/usr/bin/env tsx
/**
 * Seed the Cadence DB with fake history.
 *
 * Run: `pnpm seed` (from packages/server/)
 *
 * The scaffold ships an unimplemented stub. The builder writes the body —
 * see ./README.md for what to populate and how to make it reproducible.
 *
 * TODO(builder): implement.
 */

function main(): void {
  // TODO(builder): see ./README.md.
  // Suggested high-level steps:
  //   1. mkdirSync($CADENCE_DB_PATH dir), runMigrations()
  //   2. Wipe existing seed-user rows (idempotency)
  //   3. Insert a 'me' user row
  //   4. For each of N prior days, insert a day row and a handful of task rows
  //      with realistic status/source/category/size mix
  //   5. Insert task_signals for each task (estimate; completion or carry)
  //   6. Optionally insert a few seed user_patterns so the demo has something
  //      to show on day one
  throw new Error('not implemented: seed/seed.ts — see ./README.md');
}

main();
