import { eq } from 'drizzle-orm';
import { getDb } from '../db/client.js';
import { tasks } from '../db/schema.js';
import type { ToolContext } from '../tools/registry.js';
import { recordSignal } from './signals.js';
import { getTaskById, tasksForDay, type Task } from './tasks.js';
import { nowIso } from './time.js';

export type EvidenceFinding = { ref: string; done: boolean; summary: string };

export type EvidenceChecker = (refs: string[]) => Promise<Map<string, EvidenceFinding>>;

export type EvidenceCheckers = { jira?: EvidenceChecker; github?: EvidenceChecker };

export type AutoCompletion = {
  task: Task;
  evidence_source: 'jira' | 'github';
  evidence_ref: string;
  evidence_summary: string;
};

function autoCheckOff(taskId: string, source: 'jira' | 'github', finding: EvidenceFinding): void {
  const existing = getTaskById(taskId);

  if (!existing) return;

  getDb()
    .update(tasks)
    .set({ status: 'done', doneAt: nowIso() })
    .where(eq(tasks.id, taskId))
    .run();

  recordSignal(taskId, 'completion', {
    auto: true,
    evidence_source: source,
    evidence_ref: finding.ref,
    evidence_summary: finding.summary,
    size_actual: existing.sizeActual ?? null,
    on_time: true,
    retroactive: false,
  });
}

/**
 * Checks open (planned/in_progress) tasks on `dayId` that carry an
 * external_ref against their source of truth, and auto-completes any the
 * source says are done. Checkers are injectable; a missing, throwing, or
 * timed-out checker means that source is silently skipped — evidence is
 * opportunistic, never blocking.
 */
export async function reconcileEvidence(
  _ctx: ToolContext,
  dayId: string,
  checkers: EvidenceCheckers,
): Promise<AutoCompletion[]> {
  const open = tasksForDay(dayId).filter(
    (t) => (t.status === 'planned' || t.status === 'in_progress') && t.externalRef !== null,
  );

  const sources: Array<['jira' | 'github', EvidenceChecker | undefined]> = [
    ['jira', checkers.jira],
    ['github', checkers.github],
  ];

  const perSource = await Promise.all(
    sources.map(async ([source, checker]): Promise<AutoCompletion[]> => {
      const candidates = open.filter((t) => t.source === source);

      if (!checker || candidates.length === 0) return [];

      let findings: Map<string, EvidenceFinding>;

      try {
        findings = await checker(candidates.map((t) => t.externalRef!));
      } catch {
        return [];
      }

      return candidates.flatMap((t) => {
        const finding = findings.get(t.externalRef!);

        if (!finding?.done) return [];

        autoCheckOff(t.id, source, finding);

        return [{
          task: getTaskById(t.id)!,
          evidence_source: source,
          evidence_ref: finding.ref,
          evidence_summary: finding.summary,
        }];
      });
    }),
  );

  return perSource.flat();
}
