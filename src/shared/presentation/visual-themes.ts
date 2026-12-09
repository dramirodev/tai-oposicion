/** Single visual identity (Neobrutalismo suave); color mode remains an independent preference. */
export const VISUAL_THEMES = [
  { id: 'soft-brutalism', name: 'Neobrutalismo suave', description: 'Bordes definidos y acción en amarillo.' },
] as const;
export type VisualTheme = typeof VISUAL_THEMES[number]['id'];
export const DEFAULT_VISUAL_THEME: VisualTheme = 'soft-brutalism';
export function normalizeVisualTheme(value?: unknown): VisualTheme {
  return value === DEFAULT_VISUAL_THEME ? value : DEFAULT_VISUAL_THEME;
}
