import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createPaperRecallComposition } from '../../src/app/composition/trainers/paper-recall-composition.ts';
import { mergePaperRecallAssessmentRecords, readPaperRecallAssessments } from '../../src/adapters/local/paper-recall-assessments.ts';

describe('persistencia account-scoped de autoevaluaciones en papel', () => {
  const timestamp = new Date(2026, 9, 29, 12).getTime();
  const record = (topicId, rating, ratedAt = timestamp) => ({
    id: `2026-10-29:${topicId}`, topicId, dateKey: '2026-10-29', ratedAt, rating,
  });
  beforeEach(() => localStorage.clear());

  it('guarda, recupera, corrige y separa autoevaluaciones por cuenta', () => {
    const owner = createPaperRecallComposition({ accountId:() => 'owner-a' });
    expect(owner.mergeRemote([record('T1.01', 'remembered')])).toBe(true);
    expect(owner.mergeRemote([record('T1.01', 'not-remembered', timestamp + 1)])).toBe(true);
    expect(readPaperRecallAssessments('owner-a')).toHaveLength(1);
    expect(readPaperRecallAssessments('owner-a')[0].rating).toBe('not-remembered');
    expect(readPaperRecallAssessments('owner-b')).toEqual([]);
  });

  it('fusiona datos remotos válidos sin duplicar ni reemplazar una valoración local más reciente', () => {
    const store = createPaperRecallComposition({ accountId:() => 'owner-a' });
    store.mergeRemote([record('T1.01', 'partial')]);
    expect(store.mergeRemote([record('T1.01', 'remembered', timestamp - 1)])).toBe(false);
    expect(store.mergeRemote([record('T1.01', 'remembered', timestamp + 1)])).toBe(true);
    expect(store.get()).toHaveLength(1);
    expect(store.get()[0].rating).toBe('remembered');
    expect(mergePaperRecallAssessmentRecords('owner-a', [{ id:'bad', rating:'partial' }])).toBe(false);
  });

  it('mantiene el resultado local en cuenta invitada (null)', () => {
    const store = createPaperRecallComposition({ accountId:() => null });
    expect(store.mergeRemote([record('T2.03', 'partial')])).toBe(true);
    expect(store.get()[0]).toMatchObject({ topicId:'T2.03', rating:'partial' });
  });

  it('no confirma una autoevaluación si el navegador no permite guardarla', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new DOMException('Quota exceeded', 'QuotaExceededError'); });
    const store = createPaperRecallComposition({ accountId:() => 'owner-a' });
    expect(store.mergeRemote([record('T2.03', 'partial')])).toBe(false);
    expect(store.get()).toEqual([]);
  });
});
