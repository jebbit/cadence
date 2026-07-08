import { describe, expect, it } from 'vitest';

import { formatBrief, type BriefData } from '../src/cli/brief_format.js';
import type { Task } from '../src/domain/tasks.js';

const task = (over: Partial<Task>): Task => ({
  id: 't1',
  userId: 'u1',
  dayId: 'd1',
  originDayId: 'd1',
  source: 'user',
  externalRef: null,
  text: 'a task',
  sizeEstimate: null,
  sizeActual: null,
  category: null,
  energyTag: null,
  status: 'planned',
  carryCount: 0,
  carryReasons: '[]',
  doneAt: null,
  createdAt: '2026-07-08T09:00:00Z',
  ...over,
});

const base: BriefData = {
  date: '2026-07-08',
  tasks: [],
  suggested: [],
  autoCompleted: [],
  needsAttention: [],
  nudgeLevel: 'medium',
  throughput: null,
  meetingHours: null,
};

describe('formatBrief', () => {
  it('returns empty string when there is nothing to say', () => {
    expect(formatBrief(base)).toBe('');
  });

  it('renders plan, auto-completions, decisions, and suggestions', () => {
    const done = task({ id: 't2', text: 'fix 502', source: 'jira', externalRef: 'VWAM-593', status: 'done' });

    const out = formatBrief({
      ...base,
      tasks: [task({ text: 'follow up with Matt', source: 'jira', externalRef: 'VWAM-615' }), done],
      suggested: [task({ id: 't3', text: 'VWAM-620 spike', status: 'suggested', source: 'jira', externalRef: 'VWAM-620' })],
      autoCompleted: [{ task: done, evidence_source: 'jira', evidence_ref: 'VWAM-593', evidence_summary: 'Jira VWAM-593 → Done' }],
      needsAttention: [task({ id: 't4', text: 'prep 1:1', carryCount: 1 })],
    });

    expect(out).toContain('<cadence-brief date="2026-07-08" nudge="medium">');
    expect(out).toContain('- [ ] follow up with Matt (jira:VWAM-615) — id t1');
    expect(out).toContain('- [x] fix 502 (jira:VWAM-593) — id t2');
    expect(out).toContain('Auto-completed from evidence (1):');
    expect(out).toContain('Jira VWAM-593 → Done');
    expect(out).toContain('Needs a decision (1):');
    expect(out).toContain('Suggested, not planned (1):');
    expect(out).toContain('</cadence-brief>');
  });

  it('warns when open tasks outpace the median daily throughput', () => {
    const open = Array.from({ length: 5 }, (_, i) => task({ id: `t${i}`, text: `task ${i}` }));

    const out = formatBrief({
      ...base,
      tasks: open,
      throughput: { median: 2, activeDays: 10 },
    });

    expect(out).toContain('Pace: 5 open vs your median 2 done/day');
  });

  it('shows meeting load when present', () => {
    const out = formatBrief({
      ...base,
      tasks: [task({ text: 'follow up with Matt' })],
      meetingHours: 3.5,
    });

    expect(out).toContain('Meetings today: 3.5h.');
  });

  it('omits meeting load when zero or null', () => {
    const withZero = formatBrief({
      ...base,
      tasks: [task({ text: 'follow up with Matt' })],
      meetingHours: 0,
    });

    expect(withZero).not.toContain('Meetings today');

    const withNull = formatBrief({
      ...base,
      tasks: [task({ text: 'follow up with Matt' })],
      meetingHours: null,
    });

    expect(withNull).not.toContain('Meetings today');
  });
});
