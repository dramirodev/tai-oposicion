import { describe, expect, it } from 'vitest';
import { isPaperRecallAssessment, mergePaperRecallAssessments } from '../../src/core/domain/paper-recall-assessment.ts';

describe('autoevaluación del recuerdo del temario en papel', () => {
  const timestamp = new Date(2026, 9, 29, 12).getTime();
  const assessment = (topicId, rating, ratedAt = timestamp) => ({
    id: `2026-10-29:${topicId}`, topicId, dateKey: '2026-10-29', ratedAt, rating,
  });

  it('valida valoraciones históricas con identificador diario y rechaza temas o resultados inválidos', () => {
    expect(isPaperRecallAssessment(assessment('T1.01', 'partial'))).toBe(true);
    expect(isPaperRecallAssessment(assessment('T12.01', 'partial'))).toBe(true);
    expect(isPaperRecallAssessment(assessment('T0.01', 'partial'))).toBe(false);
    expect(isPaperRecallAssessment(assessment('T1.01', 'wrong'))).toBe(false);
  });

  it('conserva una sola valoración por tema y día, permitiendo corregirla después', () => {
    const initial = assessment('T1.01', 'remembered');
    const correction = { ...initial, rating:'not-remembered', ratedAt:timestamp + 1 };
    expect(mergePaperRecallAssessments([], [initial, correction, { ...correction, rating:'partial', ratedAt:timestamp }])).toEqual([correction]);
  });
});
