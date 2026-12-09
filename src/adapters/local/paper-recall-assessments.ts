import { mergePaperRecallAssessments, type PaperRecallAssessment } from '../../core/domain/paper-recall-assessment.js';

const keyFor = (accountId: string | null) => `tai.paper-recall.v1.${encodeURIComponent(accountId || 'guest')}`;

export function readPaperRecallAssessments(accountId: string | null): readonly PaperRecallAssessment[] {
  try {
    const serialized = localStorage.getItem(keyFor(accountId));
    if (!serialized) return [];
    const parsed: unknown = JSON.parse(serialized);
    if (!Array.isArray(parsed)) return [];
    return mergePaperRecallAssessments([], parsed);
  } catch { return []; }
}

export function mergePaperRecallAssessmentRecords(accountId: string | null, incoming: readonly unknown[]): boolean {
  const current = readPaperRecallAssessments(accountId);
  const merged = mergePaperRecallAssessments(current, incoming);
  if (merged.length === current.length && merged.every((item, index) => item.id === current[index]?.id && item.ratedAt === current[index]?.ratedAt && item.rating === current[index]?.rating)) return false;
  try { localStorage.setItem(keyFor(accountId), JSON.stringify(merged)); }
  catch { return false; /* Paper study and the session remain usable when browser storage is unavailable. */ }
  return true;
}
