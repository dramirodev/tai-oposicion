import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { VISUAL_THEMES, normalizeVisualTheme } from '../src/shared/presentation/visual-themes.js';
import { normalizeUiPreferences } from '../src/shared/presentation/ui-preferences.js';
import { cleanCfg } from '../src/adapters/local/config.js';
import { normalizeTrainingPreferences, buildDailyTrainingPlan } from '../src/core/domain/study-training-plan.js';

const bootstrap = readFileSync('public/startup-theme.js', 'utf8');
function startup() { (0, eval)(bootstrap); }
beforeEach(() => { localStorage.clear(); vi.stubGlobal('matchMedia', () => ({ matches: false })); });

describe('identidad visual única y compatibilidad', () => {
  it('mantiene únicamente neobrutalismo suave en el catálogo', () => {
    expect(VISUAL_THEMES.map(theme => theme.id)).toEqual(['soft-brutalism']);
  });
  it.each([undefined, null, '', 'unknown', 'living-notebook', 'momentum', 'tai-lab', 'classic', 'precision', 1, {}, []])('elige neobrutalismo para una elección ausente, inválida o retirada: %s', value => {
    expect(normalizeVisualTheme(value)).toBe('soft-brutalism');
  });
  it('normaliza temas visuales retirados y conserva los modos de color, tamaño y lectura', () => {
    expect(normalizeUiPreferences({ visualTheme:'precision', theme:'dark', size:2, lectura:1 })).toEqual({ visualTheme:'soft-brutalism', theme:'dark', size:2, lectura:1 });
    expect(normalizeUiPreferences({ visualTheme:'living-notebook', theme:'light' })).toEqual({ visualTheme:'soft-brutalism', theme:'light', size:0, lectura:0 });
    expect(normalizeUiPreferences({ theme:'dark' })).toEqual({ visualTheme:'soft-brutalism', theme:'dark', size:0, lectura:0 });
  });
  it('persiste soft-brutalism, descarta temas retirados en cleanCfg y aplica el tema de color antes de React por cuenta', () => {
    const saved = cleanCfg({ ui: { visualTheme:'soft-brutalism', theme:'dark', size:2, lectura:1 } });
    expect(saved.ui).toEqual({ visualTheme:'soft-brutalism', theme:'dark', size:2, lectura:1 });
    const legacy = cleanCfg({ ui: { visualTheme:'living-notebook', theme:'dark', size:2, lectura:1 } });
    expect(legacy.ui).toEqual({ theme:'dark', size:2, lectura:1 });

    const themeMeta = document.createElement('meta');
    themeMeta.name = 'theme-color';
    document.head.append(themeMeta);
    try {
      localStorage.setItem('tai.account', 'student-a');
      localStorage.setItem('tai.v1:student-a', JSON.stringify({ cfg:legacy }));
      startup();
      expect(document.documentElement.dataset.visualTheme).toBe('soft-brutalism');
      expect(document.documentElement.dataset.colorScheme).toBe('dark');
      expect(themeMeta.content).toBe('#1c1a16');
      expect(normalizeUiPreferences(legacy.ui)).toEqual({ visualTheme:'soft-brutalism', theme:'dark', size:2, lectura:1 });

      localStorage.setItem('tai.account', 'student-b');
      startup();
      expect(document.documentElement.dataset.visualTheme).toBe('soft-brutalism');
      expect(document.documentElement.dataset.colorScheme).toBe('light');
      expect(themeMeta.content).toBe('#fff9ed');

      localStorage.setItem('tai.account', 'student-a');
      startup();
      expect(document.documentElement.dataset.visualTheme).toBe('soft-brutalism');
      expect(document.documentElement.dataset.colorScheme).toBe('dark');
      expect(JSON.parse(localStorage.getItem('tai.v1:student-a')).cfg).toEqual(legacy);
    } finally {
      themeMeta.remove();
    }
  });
  it('se recupera de snapshots ilegibles sin sobrescribir los datos', () => {
    localStorage.setItem('tai.v1:guest', '{invalid');
    startup();
    expect(document.documentElement.dataset.visualTheme).toBe('soft-brutalism');
    expect(localStorage.getItem('tai.v1:guest')).toBe('{invalid');
  });
});

it('ninguna preferencia antigua genera nuevas actividades de recuerdo libre', () => {
  const input = { activities:['activeRecall'], activityVersion:3 };
  const preferences = normalizeTrainingPreferences(input);
  expect(preferences.activities).not.toContain('activeRecall');
  const plan = buildDailyTrainingPlan({ preferences, weekday:1, dueCount:10, failureCount:4, weakTopicCount:1, studiedTopicIds:['T1.01'] });
  expect(plan.activities.length).toBeGreaterThan(0);
  expect(plan.activities.every(item => item.activity !== 'activeRecall' && !item.sectionRecall)).toBe(true);
  expect(input.activities).toEqual(['activeRecall']);
});
