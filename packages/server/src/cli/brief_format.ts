import type { AutoCompletion } from '../domain/evidence.js';
import type { Task } from '../domain/tasks.js';
import type { NudgeLevel } from '../user_config.js';

export type BriefData = {
  date: string;
  tasks: Task[];
  suggested: Task[];
  autoCompleted: AutoCompletion[];
  needsAttention: Task[];
  nudgeLevel: NudgeLevel;
  throughput: { median: number; activeDays: number } | null;
  meetingHours: number | null;
};

const GLYPH: Record<string, string> = { planned: ' ', in_progress: '~', done: 'x' };

function taskLine(t: Task): string {
  const ref = t.externalRef ? ` (${t.source}:${t.externalRef})` : '';

  return `- [${GLYPH[t.status] ?? ' '}] ${t.text}${ref} — id ${t.id}`;
}

export function formatBrief(data: BriefData): string {
  const lines: string[] = [];

  const open = data.tasks.filter((t) => t.status === 'planned' || t.status === 'in_progress');

  if (data.throughput && open.length > Math.round(data.throughput.median)) {
    lines.push(
      `Pace: ${open.length} open vs your median ${data.throughput.median} done/day — consider trimming or resequencing.`,
    );
  }

  if (data.tasks.length > 0) {
    lines.push(`Plan (${data.tasks.length}):`);
    data.tasks.forEach((t) => lines.push(taskLine(t)));
  }

  if (data.autoCompleted.length > 0) {
    lines.push(`Auto-completed from evidence (${data.autoCompleted.length}):`);
    data.autoCompleted.forEach((c) => lines.push(`- ${c.task.text} — ${c.evidence_summary}`));
  }

  if (data.needsAttention.length > 0) {
    lines.push(`Needs a decision (${data.needsAttention.length}):`);
    data.needsAttention.forEach((t) =>
      lines.push(`- ${t.text} (carried ${t.carryCount}x) — id ${t.id}`),
    );
  }

  if (data.suggested.length > 0) {
    lines.push(`Suggested, not planned (${data.suggested.length}):`);
    data.suggested.forEach((t) => lines.push(taskLine(t)));
  }

  if (data.meetingHours !== null && data.meetingHours > 0) {
    lines.push(`Meetings today: ${data.meetingHours}h.`);
  }

  if (lines.length === 0) return '';

  return [
    `<cadence-brief date="${data.date}" nudge="${data.nudgeLevel}">`,
    ...lines,
    '</cadence-brief>',
  ].join('\n');
}
