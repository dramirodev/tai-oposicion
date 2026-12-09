import { isStudyTopicId } from './topic-id.js';

export type PaperRecallRating = 'remembered' | 'partial' | 'not-remembered';

/** Self-reported recall after studying the printed syllabus; it is not an objective score. */
export interface PaperRecallAssessment {
  id: string;
  topicId: string;
  dateKey: string;
  ratedAt: number;
  rating: PaperRecallRating;
}

export const MAX_PAPER_RECALL_ASSESSMENTS = 90;

const validRatings = new Set<PaperRecallRating>(['remembered', 'partial', 'not-remembered']);

export function isPaperRecallAssessment(value: unknown): value is PaperRecallAssessment {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const assessment = value as Partial<PaperRecallAssessment>;
  return isStudyTopicId(assessment.topicId)
    && typeof assessment.dateKey === 'string' && /^20\d{2}-\d{2}-\d{2}$/.test(assessment.dateKey)
    && assessment.id === `${assessment.dateKey}:${assessment.topicId}`
    && Number.isFinite(assessment.ratedAt) && assessment.ratedAt! >= 0
    && validRatings.has(assessment.rating as PaperRecallRating);
}

/** Merge by stable day/topic id; a later correction replaces only that day's self-rating. */
export function mergePaperRecallAssessments(
  current: readonly PaperRecallAssessment[],
  incoming: readonly unknown[],
): PaperRecallAssessment[] {
  const byId = new Map(current.filter(isPaperRecallAssessment).map(item => [item.id, item]));
  for (const value of incoming) {
    if (!isPaperRecallAssessment(value)) continue;
    const previous = byId.get(value.id);
    if (!previous || value.ratedAt > previous.ratedAt) byId.set(value.id, value);
  }
  return [...byId.values()].sort((left, right) => right.ratedAt - left.ratedAt).slice(0, MAX_PAPER_RECALL_ASSESSMENTS);
}
