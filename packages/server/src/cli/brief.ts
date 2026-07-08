import { handleStartDay } from '../tools/start_day.js';
import { ensureDay } from '../domain/days.js';
import { tasksForDay } from '../domain/tasks.js';
import { initRuntime } from '../runtime.js';
import { medianDailyThroughput } from '../domain/throughput.js';
import { formatBrief, type BriefData } from './brief_format.js';

/**
 * Session-start entrypoint (run by the Claude Code SessionStart hook).
 * Must never exit non-zero and must never print garbage to stdout on
 * failure — stdout becomes session context.
 */
export async function runBrief(): Promise<void> {
  try {
    const ctx = initRuntime();
    const result = await handleStartDay(ctx, {});
    const day = ensureDay(ctx.userId, result.date);
    const all = tasksForDay(day.id);

    const data: BriefData = {
      date: result.date,
      tasks: all.filter((t) => t.status !== 'suggested'),
      suggested: all.filter((t) => t.status === 'suggested'),
      autoCompleted: result.auto_completed,
      needsAttention: [...result.forgotten_check_offs, ...result.carried_over],
      nudgeLevel: result.preferences.nudge_level,
      throughput: medianDailyThroughput(ctx),
      meetingHours: day.meetingHours ?? null,
    };

    const out = formatBrief(data);

    if (out) process.stdout.write(out + '\n');
  } catch (err) {
    console.error('cadence brief failed:', (err as Error).message);
  }
}
