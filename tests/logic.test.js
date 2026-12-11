import { describe, it, expect } from 'vitest';
import { escapeHtml as esc, formatTime as fmtT, percentage as pct } from '../src/shared/presentation/format.js';
import { calculateExamScore as nota } from '../src/core/domain/scoring.js';
import { composeWeightedQuestions, estimateQuickQuestionCount, isQuestionAllowed, pickGuestQuestions, pickQuickQuestions, shuffleItems } from '../src/core/domain/selection.js';
import { analyzeTopicMastery } from '../src/core/domain/topic-mastery.js';
import { startOfStudyWeek as weekStart, aggregateWeeklyStudy, slowestQuestions, buildSimulationHistory, compareStudySessions } from '../src/core/domain/study-analytics.js';
import { aggregateWeeks, simHistory, compareSessions } from '../src/features/stats/analytics-mapper.js';
import { countFailureReasons, countLuckyCorrectAnswers, summarizeReadingSpeedFailures } from '../src/core/domain/question-performance.js';
import { mapTopicMasteryToLegacy as dominioCalc } from '../src/app/mappers/topic-mastery-mapper.js';
import { createTopicMasteryComposition } from '../src/app/composition/topics/topic-mastery-composition.js';
import { selectSpacedReviews, countReviewsByDay } from '../src/core/domain/spaced-repetition.js';
import { calculateTrapRates, selectTrapQuestions } from '../src/core/domain/traps.js';
import { ERROR_REPORT_REASONS as MOTIVOS, FAILURE_REASONS as MOTIVOS_FALLO, UI_ZOOMS as ZOOMS } from '../src/shared/presentation/study-labels.js';
import { normalizeUiPreferences as normUi } from '../src/shared/presentation/ui-preferences.js';
import { swipeDirection as swipeDir, studyKeyAction as keyAction } from '../src/shared/ui/study-input.js';
import { hiliteHtml, claveSpans, richHtml, todoCodigo } from '../src/shared/presentation/study-text.js';
import { asksForNegativeOption as pideNegativa, minimumReadingSeconds as minLectura } from '../src/core/domain/reading-strategy.js';

const shuffle = (items, random = Math.random) => shuffleItems(items, random);
const composeSim = (topics, pools, count, random = Math.random) => composeWeightedQuestions(topics.map(topic => ({ id: topic.id, weight: topic.w })), pools, count, random);
const pickQuick = (due, pools, count, random = Math.random) => pickQuickQuestions(due, pools, count, item => item.i, random);
const pickGuest = (pools, count, isSeen = () => false, excluded = new Set(), random = Math.random) => pickGuestQuestions(pools.map(pool => ({ topicId: pool.t, questions: pool.qs })), count, item => item.i, isSeen, excluded, random);
const allowed = (question, origins) => isQuestionAllowed(question.o, question.r, origins);
const pickRepaso = (items, count) => selectSpacedReviews(items.map(item => ({ topicId: item.t, dueAt: item.due, item })), count).map(review => review.item);

describe('nota', () => {
  it('aciertos suman y fallos restan un tercio', () => {
    expect(nota(60, 0, 80)).toBe(75);
    expect(nota(60, 9, 80)).toBe(71.3); // (60-3)/80
    expect(nota(80, 0, 80)).toBe(100);
  });
  it('los blancos no penalizan y n=0 no divide por cero', () => {
    expect(nota(40, 0, 80)).toBe(50);
    expect(nota(0, 0, 0)).toBe(0);
  });
  it('puede ser negativa si hay muchos fallos', () => { expect(nota(0, 30, 30)).toBeLessThan(0); });
});
describe('utilidades', () => {
  it('pct', () => { expect(pct(1, 3)).toBe(33); expect(pct(2, 0)).toBe(0); });
  it('fmtT', () => { expect(fmtT(65)).toBe('1:05'); expect(fmtT(3725)).toBe('1:02:05'); expect(fmtT(-5)).toBe('0:00'); });
  it('esc neutraliza HTML', () => {
    expect(esc('<img src=x onerror="a">')).toBe('&lt;img src=x onerror=&quot;a&quot;&gt;');
    expect(esc(null)).toBe(''); expect(esc("it's & co")).toBe('it&#39;s &amp; co');
  });
  it('allowed filtra por origen y excluye reservas', () => {
    expect(allowed({ o: 'O' }, new Set(['O']))).toBe(true);
    expect(allowed({ o: 'A' }, new Set(['O']))).toBe(false);
    expect(allowed({ o: 'O', r: 1 }, new Set(['O']))).toBe(false);
  });
  it('shuffle conserva los elementos, no muta y es determinista con rnd fijo', () => {
    const a = [1, 2, 3, 4, 5, 6]; const b = shuffle(a);
    expect(a).toEqual([1, 2, 3, 4, 5, 6]); expect([...b].sort()).toEqual(a);
    const seq = () => { let i = 0; return () => [0.1, 0.9, 0.5, 0.3, 0.7][i++ % 5]; };
    expect(shuffle(a, seq())).toEqual(shuffle(a, seq()));
  });
});

const mk = (t, n) => Array.from({ length: n }, (_, i) => ({ i: `${t}-${i}`, t }));
describe('composeSim', () => {
  const temas = [{ id: 'A', w: 6 }, { id: 'B', w: 3 }, { id: 'C', w: 1 }];
  const pools = { A: mk('A', 100), B: mk('B', 100), C: mk('C', 100) };
  it('devuelve exactamente N preguntas sin duplicados', () => {
    for (const N of [10, 40, 80, 37]) {
      const r = composeSim(temas, pools, N);
      expect(r).toHaveLength(N); expect(new Set(r.map(x => x.i)).size).toBe(N);
    }
  });
  it('reparte según el peso', () => {
    const r = composeSim(temas, pools, 100); const c = t => r.filter(x => x.t === t).length;
    expect([c('A'), c('B'), c('C')]).toEqual([60, 30, 10]);
  });
  it('si un tema tiene pocas preguntas, rellena con los demás', () => {
    const r = composeSim(temas, { A: mk('A', 2), B: mk('B', 100), C: mk('C', 100) }, 40);
    expect(r).toHaveLength(40); expect(r.filter(x => x.t === 'A')).toHaveLength(2);
  });
  it('se acorta si no hay preguntas suficientes y no falla con pools vacíos', () => {
    expect(composeSim(temas, { A: mk('A', 3), B: [], C: [] }, 40)).toHaveLength(3);
    expect(composeSim(temas, { A: [], B: [], C: [] }, 40)).toEqual([]);
  });
  it('un tema sin peso cuenta como 1 y no rompe el reparto', () => {
    const r = composeSim([{ id: 'A', w: 0 }, { id: 'B', w: 0 }], { A: mk('A', 50), B: mk('B', 50) }, 20);
    expect(r).toHaveLength(20); expect(r.filter(x => x.t === 'A')).toHaveLength(10);
  });
  it('usa solo los temas pasados (modo temas vistos)', () => {
    const r = composeSim([temas[1]], pools, 20); expect(r.every(x => x.t === 'B')).toBe(true);
  });
});

describe('dominioCalc (semáforo)', () => {
  const D = 86400000, T0 = 1_800_000_000_000;
  const mkRec = (n, okFrac, days, extra = {}) => {
    const ids = Array.from({ length: n }, (_, i) => 'q' + i);
    const recs = Object.fromEntries(ids.map((id, i) => [id, { attempts: 2, correct: i < n * okFrac ? 2 : 0, lastSeenAt: T0 - days * D, intervalStep: -1, dueAt: 0, lastResult: i < n * okFrac ? 1 : 0 }]));
    return { ids, rec: id => recs[id], ...extra };
  };
  const run = (n, okFrac, days, total = 20) => { const { ids, rec } = mkRec(n, okFrac, days); return dominioCalc([{ id: 'X', n: total }], () => ids, rec, T0)[0]; };
  it('sin datos', () => { expect(dominioCalc([{ id: 'X', n: 50 }], () => ['a'], () => undefined, T0)[0].est).toBe('n'); });
  it('pocas respuestas = sin datos', () => { expect(run(2, 1, 1, 100).est).toBe('n'); });
  it('verde: acierta, cubre y reciente', () => { expect(run(15, 0.95, 2).est).toBe('g'); });
  it('ámbar: bien pero lleva 15-30 días parado', () => { const r = run(15, 0.95, 20); expect(r.est).toBe('y'); expect(r.why).toMatch(/enfriando/); });
  it('rojo: más de 30 días sin tocar', () => { expect(run(15, 0.95, 45).est).toBe('r'); });
  it('rojo: muchos fallos', () => { expect(run(15, 0.2, 1).est).toBe('r'); });
  it('ámbar: buen acierto pero faltan preguntas por ver', () => { const r = run(6, 1, 1, 200); expect(r.est).toBe('y'); expect(r.why).toMatch(/falta ver/); });
  it('rojo por cobertura baja con acierto medio', () => { const r = run(10, 0.6, 1, 500); expect(r.est).toBe('r'); expect(r.why).toMatch(/Cobertura/); });
  it('cuenta repasos vencidos y días', () => {
    const rec = () => ({ attempts: 2, correct: 0, lastSeenAt: T0 - 3 * D, intervalStep: 0, dueAt: T0 - 1, lastResult: 0 });
    const r = dominioCalc([{ id: 'X', n: 10 }], () => ['a', 'b', 'c'], rec, T0)[0];
    expect(r.due).toBe(3); expect(r.dias).toBe(3);
  });
});

describe('composición de dominio por tema', () => {
  const T0 = 1_800_000_000_000;
  const index = { n: 1, nsup: 0, temas: [{ id: 'X', nombre: 'Tema X', n: 10 }] };
  it('obtiene estadísticas del repositorio de progreso y las convierte al modelo de pantalla', async () => {
    let calls = 0;
    const getStats = async () => { calls++; return { q1: { attempts: 6, correct: 6, lastSeenAt: T0 - 86400000, intervalStep: 1, dueAt: T0 + 86400000, lastResult: 1 } }; };
    const dominioTemas = createTopicMasteryComposition({ progressRepository: { getStats }, accountId: () => 'guest', questionIdsForTopic: () => ['q1'], now: () => T0 });
    const [topic] = await dominioTemas(index);
    expect(calls).toBe(1);
    expect(topic.seen).toBe(1);
    expect(topic.est).toBe('y');
  });

  it('descarta la carga si cambia la cuenta mientras se leen las estadísticas', async () => {
    let activeAccount = 'first';
    let finishRead;
    const getStats = () => new Promise(resolve => { finishRead = resolve; });
    const dominioTemas = createTopicMasteryComposition({ progressRepository: { getStats }, accountId: () => activeAccount, questionIdsForTopic: () => ['q1'], now: () => T0 });
    const result = dominioTemas(index);
    activeAccount = 'second';
    finishRead({ q1: { attempts: 6, correct: 6, lastSeenAt: T0, intervalStep: 1, dueAt: 0 } });
    await expect(result).rejects.toThrow('La cuenta cambió mientras se cargaba el dominio por temas.');
  });
});

describe('evolución semanal', () => {
  const day = (y, m, d, h = 12) => new Date(y, m - 1, d, h).getTime();
  it('weekStart devuelve el lunes a las 00:00', () => {
    const w = new Date(weekStart(day(2026, 10, 22))); // jueves
    expect([w.getDay(), w.getHours(), w.getDate()]).toEqual([1, 0, 19]);
    expect(new Date(weekStart(day(2026, 10, 25, 23))).getDate()).toBe(19); // domingo
    expect(new Date(weekStart(day(2026, 10, 26, 0))).getDate()).toBe(26); // lunes
  });
  const ses = (ts, a, n, secs, extra = {}) => ({ id: 's' + ts, ts, kind: 'test', a, n, f: n - a, b: 0, secs, temas: {}, tipos: {}, ...extra });
  const now = day(2026, 10, 22);
  it('agrupa por semana, rellena huecos y calcula acierto y segundos por pregunta', () => {
    const W = aggregateWeeks([ses(day(2026, 10, 20), 8, 10, 200), ses(day(2026, 10, 21), 6, 10, 100), ses(day(2026, 10, 7), 5, 10, 300)], { weeks: 4, now });
    expect(W).toHaveLength(4);
    expect(W.map(w => w.n)).toEqual([0, 10, 0, 20]);
    expect(W[3].acierto).toBe(70); expect(W[3].segPreg).toBe(15); expect(W[3].ses).toBe(2);
    expect(W[0].acierto).toBeNull();
  });
  it('ignora sesiones fuera del periodo', () => {
    const W = aggregateWeeks([ses(day(2026, 1, 5), 1, 1, 1)], { weeks: 4, now }); expect(W.every(w => w.n === 0)).toBe(true);
  });
  it('filtra por tema y por tipo', () => {
    const s1 = ses(day(2026, 10, 21), 5, 10, 100, { temas: { 'T1.01': [3, 4], 'T1.02': [2, 6] }, tipos: { D: [4, 5], I: [1, 5] } });
    expect(aggregateWeeks([s1], { tema: 'T1.01', weeks: 1, now })[0].acierto).toBe(75);
    expect(aggregateWeeks([s1], { tipo: 'I', weeks: 1, now })[0].acierto).toBe(20);
    expect(aggregateWeeks([s1], { tema: 'T9.99', weeks: 1, now })[0].n).toBe(0);
    expect(aggregateWeeks([ses(day(2026, 10, 21), 1, 1, 1)], { tipo: 'D', weeks: 1, now })[0].n).toBe(0); // sesión antigua sin tipos
  });
});

describe('preguntas lentas', () => {
  const stats = [
    { id: 'a', attempts: 3, correct: 3, lastOutcome: 1, totalSeconds: 90, timedAnswers: 3 },
    { id: 'b', attempts: 2, correct: 0, lastOutcome: 0, totalSeconds: 100, timedAnswers: 2 },
    { id: 'c', attempts: 1, correct: 1, lastOutcome: 1, totalSeconds: 20, timedAnswers: 1 },
    { id: 'd', attempts: 4, correct: 4, lastOutcome: 1, totalSeconds: 0, timedAnswers: 0 },
    { id: 'e', attempts: 1, correct: 1, lastOutcome: 1, totalSeconds: 0, timedAnswers: 0 },
  ];
  it('ordena por tiempo medio y excluye las sin cronometrar', () => {
    const l = slowestQuestions(stats); expect(l.map(x => x.id)).toEqual(['b', 'a', 'c']); expect(l[0].averageSeconds).toBe(50); expect(l[1].averageSeconds).toBe(30);
  });
  it('filtra las acertadas, el mínimo de intentos y el límite', () => {
    expect(slowestQuestions(stats, { onlyLastCorrect: true }).map(x => x.id)).toEqual(['a', 'c']);
    expect(slowestQuestions(stats, { minimumTimedAnswers: 2 }).map(x => x.id)).toEqual(['b', 'a']);
    expect(slowestQuestions(stats, { limit: 1 })).toHaveLength(1);
  });
});

describe('sesión rápida', () => {
  const Q = (t, n, p = t) => Array.from({ length: n }, (_, i) => ({ i: `${p}-${i}`, t }));
  it('estimateQuickQuestionCount: 10 por defecto y se ajusta a tu ritmo con límites', () => {
    expect(estimateQuickQuestionCount([])).toBe(10);
    const rapido = Array.from({ length: 12 }, () => ({ totalSeconds: 10, count: 1 }));
    expect(estimateQuickQuestionCount(rapido)).toBe(15); // 10 s por pregunta → tope 15
    const lento = Array.from({ length: 12 }, () => ({ totalSeconds: 100, count: 1 }));
    expect(estimateQuickQuestionCount(lento)).toBe(6); // 100 s → mínimo 6
    expect(estimateQuickQuestionCount([{ totalSeconds: 100, count: 1 }])).toBe(10); // con menos de 10 muestras se ignora
  });
  it('mezcla repasos (≤60 %) y nuevas hasta N, sin duplicados', () => {
    const r = pickQuick(Q('D', 10), [Q('A', 10), Q('B', 10)], 10);
    expect(r).toHaveLength(10); expect(new Set(r.map(x => x.i)).size).toBe(10);
    expect(r.filter(x => x.t === 'D')).toHaveLength(6);
    expect(r.filter(x => x.t === 'A')).toHaveLength(2); expect(r.filter(x => x.t === 'B')).toHaveLength(2);
  });
  it('si hay pocos repasos, el resto son nuevas', () => {
    const r = pickQuick(Q('D', 2), [Q('A', 20)], 10); expect(r).toHaveLength(10); expect(r.filter(x => x.t === 'D')).toHaveLength(2);
  });
  it('si no hay nuevas, completa con más repasos', () => {
    const r = pickQuick(Q('D', 20), [], 10); expect(r).toHaveLength(10); expect(r.every(x => x.t === 'D')).toBe(true);
  });
  it('si no hay nada devuelve vacío; si hay menos que N, devuelve lo que hay', () => {
    expect(pickQuick([], [], 10)).toEqual([]); expect(pickQuick(Q('D', 3), [Q('A', 2)], 10)).toHaveLength(5);
  });
  it('reparte las nuevas por turnos entre temas (el primero es el más débil)', () => {
    const r = pickQuick([], [Q('A', 10), Q('B', 10), Q('C', 10)], 5); const c = k => r.filter(x => x.t === k).length;
    expect([c('A'), c('B'), c('C')]).toEqual([2, 2, 1]);
  });
  it('una pregunta repetida en repasos y nuevas no sale dos veces', () => {
    const d = Q('D', 3), n = [[...d, ...Q('A', 5)]]; const r = pickQuick(d, n, 8); expect(new Set(r.map(x => x.i)).size).toBe(r.length);
  });
});

describe('historial de simulacros', () => {
  const S = (id, ts, nota, titulo, temas = {}, extra = {}) => ({ id, ts, kind: 'sim', n: 80, a: 50, f: 10, b: 20, secs: 4000, nota, titulo, temas, ...extra });
  const L = [S('b', 20, 60, 'Simulacro · Parte 1'), { ...S('x', 25, 40, 'Test'), kind: 'test' }, S('a', 10, 50, 'Simulacro · Parte 1'), S('c', 30, 70, 'Simulacro · Parte 2 (supuesto)'), S('d', 40, 66.5, 'Simulacro · Parte 1')];
  it('solo simulacros, en orden cronológico y con la parte', () => {
    const h = simHistory(L); expect(h.map(x => x.id)).toEqual(['a', 'b', 'c', 'd']); expect(h.map(x => x.part)).toEqual(['p1', 'p1', 'p2', 'p1']);
  });
  it('diferencia de nota respecto al intento anterior de la misma parte', () => {
    const h = simHistory(L); expect(h.map(x => x.dNota)).toEqual([null, 10, null, 6.5]);
  });
  it('no calcula tendencia de nota entre intentos con reglas de puntuación distintas', () => {
    const policy = { version:1, correctPoints:1, wrongPenalty:0.25, blankPoints:0 };
    const history = simHistory([S('legacy', 1, 60, 'Simulacro · Parte 1'), S('weighted', 2, 60, 'Hito · referencia', {}, { scoringPolicy:policy })]);
    expect(history.map(item => item.dNota)).toEqual([null, null]);
    const unknown = simHistory([S('legacy', 1, 60, 'Simulacro · Parte 1'), S('pending', 2, 0, 'Hito · referencia', {}, { scorePending:true, scoringPolicy:{ ...policy, wrongPenalty:null } })]);
    expect(unknown.map(item => item.id)).toEqual(['legacy']);
    const comparison = compareSessions(S('standard', 1, 60, 'Simulacro · Parte 1'), S('weighted', 2, 60, 'Hito · referencia', {}, { scoringPolicy:policy }));
    expect(comparison.dNota).toBeNull();
  });
  it('compara por tema con diferencias y huecos', () => {
    const a = S('a', 1, 50, 'p', { 'T1.01': [5, 10], 'T1.02': [2, 4] }), b = S('b', 2, 62.5, 'p', { 'T1.01': [8, 10], 'T1.03': [1, 2] });
    const c = compareSessions(a, b);
    expect(c.dNota).toBe(12.5); expect(c.rows.map(r => r.t)).toEqual(['T1.01', 'T1.02', 'T1.03']);
    expect(c.rows[0]).toMatchObject({ pa: 50, pb: 80, d: 30 }); expect(c.rows[1]).toMatchObject({ pa: 50, pb: null, d: null }); expect(c.rows[2].pa).toBeNull();
  });
});

describe('mis trampas', () => {
  const rec = (n, ok) => [n, ok, 1, -1, 0, 1, 0];
  const traps = { a: [1, 2], b: [1], c: [3], d: [3, 4], e: [] };
  const stats = { a: rec(4, 1), b: rec(4, 2), c: rec(5, 5), d: rec(2, 0), e: rec(10, 0) };
  it('ordena las trampas por tasa de fallo y exige un mínimo de respuestas', () => {
    const domainStats = Object.fromEntries(Object.entries(stats).map(([id, row]) => [id, { attempts: row[0], correct: row[1] }]));
    const rates = calculateTrapRates(domainStats, id => traps[id], 5);
    expect(rates.map(item => item.trapId)).toEqual(['1', '3']); // la 2 (4 resp.) y la 4 (2 resp.) quedan fuera por el mínimo
  });
  it('devuelve tasa y recuentos con nombres de dominio', () => {
    const domainStats = Object.fromEntries(Object.entries(stats).map(([id, row]) => [id, { attempts: row[0], correct: row[1] }]));
    const rates = calculateTrapRates(domainStats, id => traps[id], 4);
    expect(rates.map(item => item.trapId)).toEqual(['2', '1', '3']);
    expect(rates[1]).toMatchObject({ trapId: '1', responseCount: 8, errorCount: 5 }); expect(rates[1].errorRate).toBeCloseTo(0.625);
    expect(calculateTrapRates({}, () => [], 1)).toEqual([]);
  });
  const Q = (i, x) => ({ i, x });
  it('prioriza falladas, luego nuevas, y más trampas objetivo primero', () => {
    const cands = [Q('seen', [1]), Q('failed', [1]), Q('new1', [1]), Q('new2', [1, 2]), Q('otra', [9])];
    const rc = id => ({ seen: [1, 1, 1, -1, 0, 1, 0], failed: [1, 0, 1, 0, 0, 0, 0] })[id];
    const candidates = cands.map(question => ({ id: question.i, trapIds: question.x, question }));
    const r = selectTrapQuestions(candidates, id => { const row = rc(id); return row ? { lastResult: row[5] } : undefined; }, [1, 2], 10, () => 0.5).map(item => item.question.i);
    expect(r).toEqual(['failed', 'new2', 'new1', 'seen']); // 'otra' no tiene trampas objetivo
    expect(selectTrapQuestions(candidates, id => { const row = rc(id); return row ? { lastResult: row[5] } : undefined; }, [1, 2], 2, () => 0.5)).toHaveLength(2);
  });
});
describe('motivos de error', () => { it('hay una lista cerrada de motivos', () => { expect(MOTIVOS.length).toBeGreaterThan(3); }); });

describe('comodidad', () => {
  it('normUi sanea valores inválidos', () => {
    expect(normUi(null)).toEqual({ visualTheme: 'soft-brutalism', theme: 'auto', size: 0, lectura: 0 });
    expect(normUi({ theme: 'x', size: 99 })).toEqual({ visualTheme: 'soft-brutalism', theme: 'auto', size: 0, lectura: 0 });
    expect(normUi({ theme: 'dark', size: 2, lectura: 0 })).toEqual({ visualTheme: 'soft-brutalism', theme: 'dark', size: 2, lectura: 0 });
    expect(ZOOMS.length).toBe(4);
  });
  it('swipeDir exige gesto horizontal claro', () => {
    expect(swipeDir(-120, 10)).toBe('next');
    expect(swipeDir(120, -10)).toBe('prev');
    expect(swipeDir(-40, 0)).toBeNull();
    expect(swipeDir(-100, 90)).toBeNull();
    expect(swipeDir(-100, 200)).toBeNull();
  });
  it('keyAction mapea teclas', () => {
    expect(keyAction({ key: '2' }, 4)).toEqual({ type: 'option', index: 1 });
    expect(keyAction({ key: '5' }, 4)).toBeNull();
    expect(keyAction({ key: 'c' }, 4)).toEqual({ type: 'option', index: 2 });
    expect(keyAction({ key: 'd' }, 3)).toBeNull();
    expect(keyAction({ key: 'Enter' })).toEqual({ type: 'next' });
    expect(keyAction({ key: 'ArrowLeft' })).toEqual({ type: 'previous' });
    expect(keyAction({ key: 'b' })).toEqual({ type: 'blank' });
    expect(keyAction({ key: 'f' })).toEqual({ type: 'flag' });
    expect(keyAction({ key: 'a', metaKey: true })).toBeNull();
  });
});

describe('repaso espaciado: prioridad, calendario y motivos', () => {
  it('pickRepaso: las más vencidas primero y temas mezclados', () => {
    const it = [{ i: 'a1', t: 'A', due: 1 }, { i: 'a2', t: 'A', due: 2 }, { i: 'a3', t: 'A', due: 3 }, { i: 'b1', t: 'B', due: 4 }, { i: 'b2', t: 'B', due: 5 }, { i: 'c1', t: 'C', due: 99 }];
    const r = pickRepaso(it, 5);
    expect(r.map(x => x.i).sort()).toEqual(['a1', 'a2', 'a3', 'b1', 'b2']); // c1 (menos vencida) queda fuera
    for (let k = 1; k < r.length - 1; k++) expect(r[k].t === r[k - 1].t && r.slice(k).some(x => x.t !== r[k].t)).toBe(false);
    expect(pickRepaso([], 5)).toEqual([]);
  });
  it('countReviewsByDay agrupa por día y acumula las atrasadas en hoy', () => {
    const now = new Date(2026, 9, 22, 15).getTime(), D = 86400000, d0 = new Date(2026, 9, 22).getTime();
    const st = [
      { intervalStep: 0, dueAt: d0 - 3 * D },
      { intervalStep: 1, dueAt: d0 + 1000 },
      { intervalStep: 0, dueAt: d0 + 2 * D + 5 },
      { intervalStep: -1, dueAt: 0 },
      { intervalStep: 2, dueAt: d0 + 40 * D },
      { intervalStep: -1, dueAt: 0, lastSeenAt: d0, lastResult: 1, syllabusReviewed: true, syllabusReviewedAt: d0 + D },
    ];
    const c = countReviewsByDay(st, now, 14);
    expect(c[0]).toBe(2); expect(c[2]).toBe(1); expect(c[3]).toBe(1); expect(c.reduce((a, b) => a + b, 0)).toBe(4);
  });
  it('countFailureReasons cuenta solo si la última respuesta fue fallo', () => {
    const st = [
      { id: 'a', lastOutcome: 0, lastReasonCode: 1 },
      { id: 'b', lastOutcome: 0, lastReasonCode: 2 },
      { id: 'c', lastOutcome: 1, lastReasonCode: 2 },
      { id: 'd', lastOutcome: 0, lastReasonCode: 2 },
    ];
    expect(countFailureReasons(st)).toEqual([0, 1, 2, 0, 0, 0, 0, 0]); expect(MOTIVOS_FALLO.length).toBe(8); expect(MOTIVOS_FALLO[5]).toBe('No lo sabía');
  });
});

describe('no lo sabía y suerte', () => {
  it('countFailureReasons cuenta «No lo sabía» (5) y countLuckyCorrectAnswers cuenta aciertos con marca 6', () => {
    const st = [
      { id: 'a', lastOutcome: 0, lastReasonCode: 5 },
      { id: 'b', lastOutcome: 1, lastReasonCode: 6 },
      { id: 'c', lastOutcome: 0, lastReasonCode: 6 },
      { id: 'd', lastOutcome: 1, lastReasonCode: 0 },
    ];
    expect(countFailureReasons(st)).toEqual([0, 0, 0, 0, 0, 1, 0, 0]); expect(countLuckyCorrectAnswers(st)).toBe(1);
  });
});

describe('hiliteHtml', () => {
  it('resalta el fragmento que responde', () => {
    const h = hiliteHtml('El Congreso se compone de un mínimo de 300 y un máximo de 400 Diputados elegidos.', 'De un mínimo de 300 y de un máximo de 400.');
    expect(h).toContain('<b class="hl">');
    expect(h).toContain('300');
  });
  it('escapa HTML y no marca si no hay coincidencia', () => {
    const html = hiliteHtml('a <b>x</b>', 'zzzz');
    expect(html).toContain('&lt;b&gt;');
    expect(html).toContain('&lt;/b&gt;');
    expect(html).not.toContain('<b>x</b>');
  });
  it('mantiene como código los ejemplos OCR de Java aunque no coincidan con la respuesta', () => {
    const html = hiliteHtml('@ManyToMany(cascade=CascadeType.ALL) … private Set<Profesor> profesores;', 'respuesta sin coincidencias');
    expect(html).toContain('<code class="cd">');
    expect(html).toContain('&lt;Profesor&gt;');
    expect(html).not.toContain('<Profesor>');
  });
  it('conserva el formato de código y el resaltado dentro de las citas del temario', () => {
    const annotation = hiliteHtml('@ManyToMany(mappedBy = "courses")', 'zzzz');
    expect(annotation).toContain('<code class="cd">@ManyToMany(mappedBy = &quot;courses&quot;)</code>');
    expect(richHtml('variable_estructura.nombre_variable')).toBe('<code class="cd">variable_estructura.nombre_variable</code>');
    expect(richHtml('x ^ y')).toBe('<code class="cd">x ^ y</code>');
  });
});

describe('lectura atenta', () => {
  it('resalta negaciones en mayúsculas, absolutos y cifras', () => {
    const h = richHtml('Señale la INCORRECTA: el plazo es de 10 días y SOLO se aplica ÚNICAMENTE a no pocos', true);
    expect(h).toContain('<mark class="kw">INCORRECTA</mark>');
    expect(h).toContain('<mark class="kw">SOLO</mark>');
    expect(h).toContain('<mark class="kw">ÚNICAMENTE</mark>');
    expect(h).toContain('<mark class="kw">10 días</mark>');
    expect(h).not.toContain('>no<');
    expect(richHtml('El artículo 1.1 de la Constitución', true)).toContain('<mark class="kw">1.1</mark> de');
  });
  it('escapa HTML', () => { expect(richHtml('<b>NO</b>', true)).toContain('&lt;b&gt;'); });
  it('detecta si piden la negativa', () => {
    expect(pideNegativa('Señale la respuesta INCORRECTA')).toBe(true);
    expect(pideNegativa('¿Qué puerto usa SSH?')).toBe(false);
  });
  it('minLectura acotada', () => {
    expect(minLectura({ statement: 'a', options: ['b'] })).toBe(4);
    expect(minLectura({ statement: 'x '.repeat(500), options: [] })).toBe(30);
  });
  it('velocidad cuenta fallos con motivo 7', () => {
    const v = summarizeReadingSpeedFailures([
      { id: 'a', lastOutcome: 0, lastReasonCode: 7 },
      { id: 'b', lastOutcome: 0, lastReasonCode: 1 },
      { id: 'c', lastOutcome: 1, lastReasonCode: 7 },
    ]);
    expect(v).toMatchObject({ count: 1, taggedFailureCount: 2, percent: 50, questionIds: ['a'] });
  });
});

describe('richHtml (código)', () => {
  it('escapa siempre y marca sentencias SQL, comandos y etiquetas', () => {
    const sql = richHtml('¿Qué devuelve SELECT * FROM A WHERE B IS NULL; en SQL?');
    expect(sql).toContain('<code class="cd"><b class="sk">SELECT</b> * <b class="sk">FROM</b>');
    expect(sql).toContain('en SQL?');
    expect(richHtml('El comando chmod 755 f.txt y la opción -R')).toMatch(/<code class="cd">chmod 755 f.txt<\/code>/);
    expect(richHtml('El comando ln -s /etc/passwd /home/usuario/claves:')).toBe('El comando <code class="cd">ln -s /etc/passwd /home/usuario/claves</code>:');
    const evil = richHtml('<script>alert(1)</script> y <img src=x onerror=alert(1)>');
    expect(evil).not.toMatch(/<script|<img/);
    expect(evil).toContain('&lt;script&gt;');
    expect(richHtml('La Constitución Española de 1978 (CE) regula la Corona.')).not.toContain('<code');
    expect(richHtml('Lenguaje C++ y Node.js son conocidos')).not.toContain('<code');
    expect(richHtml('Dada la relación R1={ad, ae, af, bd, cd} y la relación R2={ae, cd}, ¿cuál será el resultado de la operación R1- R2?')).not.toContain('<code');
  });
  it('combina palabras clave de lectura fuera del código', () => {
    const h = richHtml('Señale la INCORRECTA sobre SELECT.', true);
    expect(h).toContain('<mark class="kw">INCORRECTA</mark>');
    expect(h).toContain('<code class="cd"><b class="sk">SELECT</b></code>');
  });
  it('un fragmento de código con identificadores sueltos queda en un solo bloque', () => {
    const h = richHtml('siguiente código: a=10,b; b=a++;');
    expect(h).toContain('<code class="cd">a=10,b; b=a++;</code>');
    expect(richHtml('a=10, b=10')).toBe('<code class="cd">a=10, b=10</code>');
  });
});

describe('richHtml: opciones que son todo código', () => {
  it('pinta la opción entera como un único bloque y deja el punto final fuera (o lo quita si es un bloque)', () => {
    const strip = h => h.replace(/<b class="sk">|<\/b>/g, '');
    expect(strip(richHtml('GRANT.'))).toBe('<code class="cd">GRANT</code>.');
    expect(strip(richHtml('/sbin.'))).toBe('<code class="cd">/sbin</code>.');
    expect(strip(richHtml('((a>b) and (a<d)) or ((a==d) and (b<=a)).'))).toBe('<code class="cd blk">((a&gt;b) and (a&lt;d)) or ((a==d) and (b&lt;=a)).</code>');
    expect(strip(richHtml('MODIFY TABLE P ADD COLUMN (sexo VARCHAR2(10))'))).toBe('<code class="cd blk">MODIFY TABLE P ADD COLUMN (sexo VARCHAR2(10))</code>');
    expect(richHtml('for (int i=0; i<12; i++) x[i];')).toMatch(/^<code class="cd blk">for \(int i=0; i&lt;12; i\+\+\) x\[i\];<\/code>$/);
  });
  it('no convierte en código la prosa', () => {
    for (const t of ['La dirección de memoria de b.', 'I Plan 2012-2014; II Plan 2014-2016.', 'Solo obligatorio <html>.', 'BYOD', 'HTTP, FTP (puerto 21)', 'Permite ejecutar SELECT SYSDATE FROM DUAL.'])
      expect(todoCodigo(t)).toBe(false);
    // SELECT sin FROM dentro de una frase no es una sentencia
    expect(richHtml('Obtener en una sentencia SELECT grupos de tuplas.')).toBe('Obtener en una sentencia <code class="cd"><b class="sk">SELECT</b></code> grupos de tuplas.');
    // sentencia en minúsculas con FROM sí lo es
    expect(richHtml('Tras int *a,b; a=&b; la variable a contiene:')).toContain('<code class="cd">int *a,b; a=&amp;b;</code>');
    expect(richHtml('Dada la sentencia: select nombre from pacientes where x=1')).toContain('<code class="cd">select nombre from pacientes where x=1</code>');
  });
  it('evita falsos positivos en matemáticas, siglas, perfiles de firma y prosa', () => {
    for (const prose of [
      '¿Qué unidad de capacidad de información corresponde a 2^80 bytes?',
      '10^18 bytes.',
      '¿Cuál de los siguientes algoritmos de ordenación es de complejidad O(n log n)?',
      'La integración con eIDAS se realiza a través de @Firma o @GEO.',
      'Incluye las bibliotecas nativas de C/C++ y Haskell++.',
      'El perfil mínimo será -BES, -T (Timestamped), -EPES o -XL, y nunca -A ni -C.',
      'Si tenemos (a>c) OR (d>a) AND NOT((d<a) AND (b>c)), ¿para cuáles de d={5,7,9,11} es verdadera?',
      'Con los permisos rwxrw-r-- sobre un archivo',
      'Razor utiliza el @símbolo para la transición.',
      'La sentencia INSERT agrega uno o más registros a una tabla.',
      'No se puede incluir una sentencia select en la cláusula from.',
      'La pérdida de integridad; informará al respecto.',
    ]) {
      const dom = new DOMParser().parseFromString(richHtml(prose), 'text/html');
      const codes = [...dom.querySelectorAll('code.cd')].map(node => node.textContent || '');
      for (const code of codes) {
        expect(code).not.toMatch(/2\^80|10\^18|O\(n|@Firma|@GEO|C\+\+|-BES|-EPES|-XL|¿para|r--|@s|INSERT agrega|select en la/);
      }
      expect(dom.querySelectorAll('code.cd').length).toBeLessThanOrEqual(prose.includes('INSERT') ? 1 : prose.includes('OR') ? 1 : 0);
    }
    const grantCodes = [...new DOMParser().parseFromString(richHtml('¿Qué significa la opción WITH GRANT OPTION de la sentencia GRANT?'), 'text/html').querySelectorAll('code.cd')].map(n => n.textContent);
    expect(grantCodes).toEqual(['WITH GRANT OPTION', 'GRANT']);
    const caretAndOpCodes = [...new DOMParser().parseFromString(richHtml('El carácter ^ representa inicio de línea y operador != significa distinto.'), 'text/html').querySelectorAll('code.cd')].map(n => n.textContent);
    expect(caretAndOpCodes).toEqual(['!=']);
  });
  it('detecta código completo con backticks, XML, CLI, CSS, declaraciones y bloques multilínea', () => {
    const domBacktick = new DOMParser().parseFromString(richHtml('En Git, una operación `pull` consiste en:'), 'text/html');
    expect([...domBacktick.querySelectorAll('code.cd')].map(n => n.textContent)).toEqual(['pull']);

    const domMeta = new DOMParser().parseFromString(richHtml('En `<meta name="viewport" content="width=device-width, initial-scale=1">`, ¿qué solicita `width=device-width`?'), 'text/html');
    expect([...domMeta.querySelectorAll('code.cd')].map(n => n.textContent)).toEqual([
      '<meta name="viewport" content="width=device-width, initial-scale=1">',
      'width=device-width',
    ]);

    const xml = '<?xml version="1.0" encoding="UTF-8"?><alumno><id_alumno>10</id_alumno><nombre>Juan Pérez</nombre></alumno>';
    const domXml = new DOMParser().parseFromString(richHtml(xml), 'text/html');
    expect(domXml.querySelectorAll('code.cd.blk')).toHaveLength(1);
    expect(domXml.querySelector('code.cd.blk')?.textContent).toBe(xml);

    const domXmlFrag = new DOMParser().parseFromString(richHtml('Dado XML: <?xml version="1.0" encoding="UTF-8" ?> <vehiculos><v>uno</v></vehiculos>'), 'text/html');
    expect([...domXmlFrag.querySelectorAll('code.cd')].map(n => n.textContent)).toEqual(['<?xml version="1.0" encoding="UTF-8" ?> <vehiculos><v>uno</v></vehiculos>']);

    expect(richHtml('Tras "passwd -n 10 -x 60 -w 7 -i 4 anabel", ¿cuántos días?')).toContain('<code class="cd">passwd -n 10 -x 60 -w 7 -i 4 anabel</code>');
    expect(richHtml('El comando "mysql -u root -p --database=aprobadosTAI < 01.sql" realiza:')).toContain('<code class="cd">mysql -u root -p --database=aprobadosTAI &lt; 01.sql</code>');
    expect(richHtml('Se usa git config --global user.name "Pablo Arellano"')).toContain('<code class="cd">git config --global user.name &quot;Pablo Arellano&quot;</code>');
    expect(richHtml('En JavaScript: const paciente1 = { edad: 3, andaluz: true };')).toContain('<code class="cd">const paciente1 = { edad: 3, andaluz: true };</code>');
    expect(richHtml('Declaración: private static int i = 3;')).toContain('<code class="cd">private static int i = 3;</code>');
    expect(richHtml('¿Cuántas veces se ejecuta for (int x = 10; x > 1; --x)?')).toContain('<code class="cd">for (int x = 10; x &gt; 1; --x)</code>');
    expect(richHtml('x=6; y=++x; z=y--')).toBe('<code class="cd">x=6; y=++x; z=y--</code>');
    expect(richHtml('Dadas únicamente las reglas p span { color: red; } y h1 span { color: blue; },')).toBe('Dadas únicamente las reglas <code class="cd">p span { color: red; }</code> y <code class="cd">h1 span { color: blue; }</code>,');
    expect(richHtml('Si se define tr:nth-child(2) {color: red;} sobre <table><tr><td>uno</td></tr></table>')).toBe('Si se define <code class="cd">tr:nth-child(2) {color: red;}</code> sobre <code class="cd">&lt;table&gt;&lt;tr&gt;&lt;td&gt;uno&lt;/td&gt;&lt;/tr&gt;&lt;/table&gt;</code>');
    expect(richHtml('La expresión (a + b) % 2 == 0 ? c + 4 : c - 2 da:')).toBe('La expresión <code class="cd">(a + b) % 2 == 0 ? c + 4 : c - 2</code> da:');
    expect(richHtml('En Oracle:\nSELECT p.nombre FROM PACIENTE p\nWHERE p.riesgo=\'ALTO\';')).toContain('<code class="cd blk"><b class="sk">SELECT</b>');
  });
  it('conserva sentencias SQL completas con alias cortos, citas, DDL y elipsis sin partir ni tragar prosa', () => {
    const queryAlias = 'SELECT o.nombre_organismo, SUM(c.importe) AS total_adjudicado FROM organismos o LEFT JOIN contratos c ON o.id_organismo = c.id_organismo GROUP BY o.nombre_organismo;';
    expect(todoCodigo(queryAlias)).toBe(true);
    const domAlias = new DOMParser().parseFromString(richHtml(queryAlias), 'text/html');
    expect(domAlias.querySelectorAll('code.cd.blk')).toHaveLength(1);
    expect(domAlias.querySelector('code.cd.blk')?.textContent).toBe(queryAlias);

    const insertTil = "INSERT INTO CuerpoBecado (Codigo, Denominacion) VALUES ('TAI', 'Técnico Auxiliar de Informática');";
    expect(todoCodigo(insertTil)).toBe(true);
    const longSubquery = "SELECT * FROM FicheroAdjunto WHERE Denominacion NOT LIKE '%.pdf' AND IdSolicitudBeca = (SELECT IdSolicitudBeca FROM SolicitudBeca WHERE AñoConvocatoria = 2024 AND IdInteresado = (SELECT IdInteresado FROM Interesado WHERE DocumentoIdentidad = '00000000T'));";
    expect(todoCodigo(longSubquery)).toBe(true);

    const quotedTemplate = '¿Cuántas tuplas devuelve una sentencia SQL del tipo "SELECT ... FROM Tabla1 LEFT OUTER JOIN Tabla2 ON ..."?';
    const domQuoted = new DOMParser().parseFromString(richHtml(quotedTemplate), 'text/html');
    expect([...domQuoted.querySelectorAll('code.cd')].map(n => n.textContent)).toEqual(['SELECT ... FROM Tabla1 LEFT OUTER JOIN Tabla2 ON ...']);

    const aliasQuestion = 'En SELECT c.nif ... FROM ciudadanos c, autorizaciones a WHERE c.nif = a.nif, c y a son:';
    const domAliasQuestion = new DOMParser().parseFromString(richHtml(aliasQuestion), 'text/html');
    expect([...domAliasQuestion.querySelectorAll('code.cd')].map(n => n.textContent)).toEqual(['SELECT c.nif ... FROM ciudadanos c, autorizaciones a WHERE c.nif = a.nif']);
    expect(richHtml(aliasQuestion)).toContain('</code>, c y a son:');

    expect(richHtml('CREATE DOMAIN.')).toBe('<code class="cd"><b class="sk">CREATE</b> <b class="sk">DOMAIN</b></code>.');
    expect(richHtml('CREATE ASSERTION.')).toBe('<code class="cd"><b class="sk">CREATE</b> <b class="sk">ASSERTION</b></code>.');

    const mixedDelete = 'DELETE FROM t1, t2 WHERE t1.a=t2.a; Dado el siguiente esquema de bases de datos: Proveedores';
    expect(todoCodigo(mixedDelete)).toBe(false);
    const domMixed = new DOMParser().parseFromString(richHtml(mixedDelete), 'text/html');
    expect([...domMixed.querySelectorAll('code.cd')].map(n => n.textContent)).toEqual(['DELETE FROM t1, t2 WHERE t1.a=t2.a;']);
  });
});

describe('sesión rápida de invitado', () => {
  const pool = (t, n) => ({ t, qs: Array.from({ length: n }, (_, k) => ({ i: `${t}-${k}`, t })) });
  const pools = ['A', 'B', 'C', 'D', 'E', 'F'].map(t => pool(t, 5));
  it('una pregunta por tema', () => {
    const r = pickGuest(pools, 4);
    expect(r).toHaveLength(4); expect(new Set(r.map(q => q.t)).size).toBe(4);
  });
  it('no repite las de la sesión anterior ni las ya vistas si hay otras', () => {
    const evitar = new Set(pools.flatMap(p => p.qs.slice(0, 4).map(q => q.i)));
    for (let k = 0; k < 20; k++) for (const q of pickGuest(pools, 6, () => false, evitar)) expect(q.i.endsWith('-4')).toBe(true);
    const vistas = id => !id.endsWith('-3');
    for (let k = 0; k < 20; k++) for (const q of pickGuest(pools, 6, vistas)) expect(q.i.endsWith('-3')).toBe(true);
  });
  it('varía entre llamadas y no falla si faltan preguntas', () => {
    const firmas = new Set(Array.from({ length: 30 }, () => pickGuest(pools, 3).map(q => q.i).join()));
    expect(firmas.size).toBeGreaterThan(5);
    expect(pickGuest([pool('A', 0), pool('B', 1)], 5)).toHaveLength(1);
  });
});
