import { questionNotice } from '../../../shared/presentation/study-content.js';
import { isEditorialQuarantineActive, questionReviewOverride } from '../../../core/domain/question-review-overrides.js';
import type { QuestionRecord } from '../../../core/domain/question-record.js';

export interface StudyCard {
  editorialNotice?: string;
  id: string; t: string; q: string; a: string; nota?: string; ref?: string; tipo?: string; src?: string;
  np?: number; source?: { url: string; title?: string; page?: number; verified: boolean }; supTexto?: string; cp?: string; caduca?: boolean;
}

export function cardFromFailedQuestion(question: { i: string; t: string; q: string; a: readonly string[]; c: number; n?: string; u?: string }) {
  return { id: `FC-Q-${question.i}`, t: question.t, tipo: 'fallo', src: 'fallo', q: question.q, a: question.a[question.c], nota: question.n || '', ref: question.u || '' };
}

export interface CardsCompositionDependencies {
  loadQuestionMetadata(): Promise<unknown>;
  failedCardQuestionIds(): readonly string[];
  loadQuestionsById(ids: string[]): Promise<QuestionRecord[]>;
  loadJson<T>(url: string): Promise<T>;
  verifiedSources: Readonly<Record<string, QuestionRecord['source']>>;
}

/** Loads historical curated and failed-question cards for legacy error reports and exports. */
export function createCardsComposition(dependencies: CardsCompositionDependencies): { loadAllCards(): Promise<StudyCard[]> } {
  let cardIndex: Record<string, unknown> | undefined;
  const cardCache = new Map<string, Promise<Record<string, unknown>[]>>();

  async function loadCuratedCards(): Promise<StudyCard[]> {
    if (cardIndex === undefined) {
      try { cardIndex = (await dependencies.loadJson<{ temas?: Record<string, unknown> }>('cards/index.json')).temas || {}; }
      catch { return []; }
    }
    const topicIds = Object.keys(cardIndex);
    for (const topicId of topicIds) {
      if (!cardCache.has(topicId)) {
        cardCache.set(topicId, dependencies.loadJson<Record<string, unknown>[]>(`cards/${topicId}.json`).catch(error => {
          cardCache.delete(topicId);
          throw error;
        }));
      }
    }
    const lists = await Promise.all(topicIds.map(topicId => cardCache.get(topicId)?.catch(() => []) ?? Promise.resolve([])));
    return lists.flatMap((items, index) => items
      .filter(card => card && card.id && card.q && card.a && !card.revisar)
      .map(card => ({ ...card, t: topicIds[index] } as unknown as StudyCard)));
  }

  async function loadAllCards(): Promise<StudyCard[]> {
    await dependencies.loadQuestionMetadata();
    const questionIds = dependencies.failedCardQuestionIds();
    const questions = await dependencies.loadQuestionsById([...questionIds]);
    const failures = questions.filter(item => !isEditorialQuarantineActive(item)).map(question => ({
      ...cardFromFailedQuestion(question),
      np: question.np,
      ...(questionReviewOverride(question.i) ? { editorialNotice: questionNotice(question) } : {}),
      source: question.source || dependencies.verifiedSources[question.i],
      supTexto: question.supTexto,
      cp: question.cp,
    } as StudyCard));
    return [...await loadCuratedCards(), ...failures];
  }

  return { loadAllCards };
}
