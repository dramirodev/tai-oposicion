import 'fake-indexeddb/auto';
import { beforeEach, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
let store, engine, sessionStateStore;
beforeEach(async () => {
  localStorage.clear(); vi.resetModules();
  vi.stubGlobal('fetch', async url => ({ ok: true, json: async () => JSON.parse(readFileSync('public/' + url, 'utf8')) }));
  store = await import('../src/adapters/local/local-progress-store.js'); engine = await import('../src/app/composition/study/study-engine-composition.js');
  sessionStateStore = (await import('../src/app/session-state-store.js')).sessionStateStore;
  await (await import('../src/adapters/http/study-question-catalog.js')).getMetadata();
});
it('store avisa después de persistir y permite cancelar la suscripción', () => {
  const snapshots = [];
  const off = store.subscribe(() => snapshots.push(JSON.parse(localStorage.getItem('tai.v1:guest'))));
  store.record('Q1', 'T1.01', 0, 1000);
  store.setCfg('ui', { theme: 'dark', size: 1 });
  expect(snapshots).toHaveLength(2);
  expect(snapshots[0].stats.Q1[0]).toBe(1);
  expect(snapshots[1].cfg.ui.theme).toBe('dark');
  off(); store.resetAll(); expect(snapshots).toHaveLength(2);
});
it('engine notifica creación, respuestas, reloj, navegación, revisión, pausa y cierre', () => {
  const qs = JSON.parse(readFileSync('public/data/T1.01.json', 'utf8')).slice(0, 2);
  const seen = [];
  const off = engine.subscribe(() => seen.push(JSON.stringify(engine.getSnapshot())));
  const run = engine.createRun({ kind: 'test', feedback: false, items: qs });
  expect(seen.length).toBeGreaterThan(0);
  for (const change of [
    () => engine.answerDeferred(engine.getCurrentRun(), 1), () => engine.tickCurrentRun(1000),
    () => engine.tickCurrentRun(3000), () => engine.setQuestionIndex(1),
    () => engine.toggleReviewQuestion(), () => engine.setQuestionIndex(0),
    () => engine.setRunPaused(true), () => engine.setRunPaused(false),
    () => engine.finishCurrentRun(),
  ]) {
    const before = seen.length; change(); expect(seen.length).toBeGreaterThan(before);
  }
  expect(engine.getSnapshot().last.ses.n).toBe(2);
  off(); const before = seen.length; sessionStateStore.setState({ last: null });
  expect(seen).toHaveLength(before);
});
it('el reloj de una prueba no cuenta el tiempo que pasa con el diálogo de pausa abierto', () => {
  const questions = JSON.parse(readFileSync('public/data/T1.01.json', 'utf8')).slice(0, 1);
  const startedAt = 1_800_000_000_000;
  const clock = vi.spyOn(Date, 'now').mockReturnValue(startedAt);
  try {
    engine.createRun({ kind:'test', feedback:false, items:questions, limit:10 });
    engine.tickCurrentRun(startedAt + 1_000);
    engine.tickCurrentRun(startedAt + 7_000);
    clock.mockReturnValue(startedAt + 9_000);
    engine.setRunPaused(true);
    expect(engine.getSnapshot().run).toMatchObject({ paused:true, secs:8, since:null, base:8 });

    engine.tickCurrentRun(startedAt + 20_000);
    expect(engine.getSnapshot().run).toMatchObject({ paused:true, secs:8 });

    clock.mockReturnValue(startedAt + 30_000);
    engine.setRunPaused(false);
    engine.tickCurrentRun(startedAt + 35_000);
    expect(engine.getSnapshot().run).toMatchObject({ paused:false, secs:13, since:startedAt + 30_000, base:8 });
  } finally { clock.mockRestore(); }
});
it('cada actualización conserva el snapshot anterior de la sesión', () => {
  const qs = JSON.parse(readFileSync('public/data/T1.01.json', 'utf8')).slice(0, 1);
  engine.createRun({ kind: 'sim', feedback: false, items: qs });
  const previous = engine.getSnapshot(), previousRun = previous.run, previousAnswers = previousRun.ans;

  engine.answerDeferred(engine.getCurrentRun(), qs[0].c);

  expect(previous.run).toBe(previousRun);
  expect(previousAnswers[0]).toBeUndefined();
  expect(engine.getSnapshot()).not.toBe(previous);
  expect(engine.getCurrentRun().ans[0]).toBe(qs[0].c);
  engine.clearActiveRun();
});
it('engine avisa del cambio de cuenta y mantiene la identidad de la sesión', () => {
  const qs = JSON.parse(readFileSync('public/data/T1.01.json', 'utf8')).slice(0, 1);
  const run = engine.createRun({ kind: 'test', feedback: true, items: qs });
  expect(engine.getSnapshot().run).toBe(run);
  const fn = vi.fn(); const off = engine.subscribe(fn);
  store.switchAccount('another');
  expect(engine.getSnapshot().run).toBeNull(); expect(fn).toHaveBeenCalled(); off();
});
