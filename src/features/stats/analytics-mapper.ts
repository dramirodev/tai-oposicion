import { officialSessionQuota } from '../../core/domain/simulation-scenarios.js';
import { aggregateWeeklyStudy, buildSimulationHistory, compareStudySessions, type StudySessionSummary } from '../../core/domain/study-analytics.js';
import type { SimulationScoringPolicy } from '../../core/domain/simulation-scoring.js';

export interface LegacySession {
  id: string; ts: number; kind: 'sim' | 'rev' | 'test'; n: number; a: number; f: number; b: number; secs: number; nota: number;
  scorePending?: boolean;
  scoringPolicy?: SimulationScoringPolicy;
  temas?: Readonly<Record<string, readonly [number, number]>>;
  tipos?: Readonly<Record<string, readonly [number, number]>>;
  titulo?: string;
}

function toStudySession(session: LegacySession): StudySessionSummary {
  const officialQuota = officialSessionQuota(session.id);
  const breakdown = (values?: Readonly<Record<string, readonly [number, number]>>) => values
    ? Object.fromEntries(Object.entries(values).map(([key, [correct, total]]) => [key, { correct, total }]))
    : undefined;
  return {
    id: session.id,
    startedAt: session.ts,
    mode: session.kind === 'sim' ? 'simulation' : 'practice',
    ...(session.kind === 'sim' ? { practicePart: officialQuota ? 'both' as const : /Parte 2/.test(session.titulo || '') ? 2 as const : 1 as const } : {}),
    questionCount: session.n,
    correctCount: session.a,
    score: session.nota,
    ...(session.scorePending ? { scorePending: true } : {}),
    ...(session.scoringPolicy ? { scoringPolicyKey: `v${session.scoringPolicy.version}:${JSON.stringify([session.scoringPolicy.correctPoints, session.scoringPolicy.wrongPenalty, session.scoringPolicy.blankPoints])}` } : {}),
    ...(officialQuota ? { scoringPolicyKey: `tai-li-2025:${officialQuota}` } : {}),
    durationSeconds: session.secs,
    byTopic: breakdown(session.temas),
    byQuestionType: breakdown(session.tipos),
  };
}

export function aggregateWeeks(sessions: readonly LegacySession[], options: { tema?: string; tipo?: string; weeks?: number; now?: number } = {}) {
  return aggregateWeeklyStudy(sessions.map(toStudySession), { topicId: options.tema, questionType: options.tipo, weeks: options.weeks, now: options.now ?? Date.now() })
    .map(week => ({ start: week.weekStart, n: week.questionCount, ok: week.correctCount, secs: week.durationSeconds, ses: week.sessionCount, acierto: week.accuracyPercent, segPreg: week.secondsPerQuestion }));
}

export function simHistory(sessions: readonly LegacySession[]) {
  return buildSimulationHistory(sessions.map(toStudySession)).map(({ session, part, scoreDelta }) => ({
    ...sessions.find(item => item.id === session.id)!, part: part === 'both' ? 'both' : part === 2 ? 'p2' : 'p1', dNota: scoreDelta,
  }));
}

export function compareSessions(first: LegacySession, second: LegacySession) {
  const result = compareStudySessions(toStudySession(first), toStudySession(second));
  return {
    rows: result.topics.map(row => ({ t: row.topicId, pa: row.firstAccuracy, pb: row.secondAccuracy, na: row.firstQuestionCount, nb: row.secondQuestionCount, d: row.delta })),
    dNota: result.scoreDelta,
    dAcierto: result.accuracyDelta,
    dSeg: result.secondsPerQuestionDelta,
  };
}
