import { mergePaperRecallAssessmentRecords, readPaperRecallAssessments } from '../../../adapters/local/paper-recall-assessments.js';

export function createPaperRecallComposition(dependencies: {
  accountId(): string | null;
}) {
  return {
    get: () => readPaperRecallAssessments(dependencies.accountId()),
    mergeRemote(value: unknown): boolean {
      return Array.isArray(value) && mergePaperRecallAssessmentRecords(dependencies.accountId(), value);
    },
  };
}
