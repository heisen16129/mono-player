/** Public presentation tokens only. No wallpaper URL, theme config, CSS selectors or credentials. */
export const pageThemeColors = [
  '--smw-bg-panel', '--smw-bg-input', '--smw-bg-hover', '--smw-bg-selected',
  '--smw-border', '--smw-border-soft', '--smw-text-primary', '--smw-text-body',
  '--smw-text-secondary', '--smw-button-primary', '--smw-error-text', '--smw-scrollbar-thumb',
] as const;

export type PageThemeColor = typeof pageThemeColors[number];
export type PageThemeSnapshot = {
  colorScheme: 'light' | 'dark' | 'normal';
  colors: Partial<Record<PageThemeColor, string>>;
};

export function validatePageTheme(input: unknown, isColor: (value: string) => boolean): PageThemeSnapshot | undefined {
  if (!input || typeof input !== 'object') return;
  const { colorScheme, colors } = input as Record<string, unknown>;
  if (colorScheme !== 'light' && colorScheme !== 'dark' && colorScheme !== 'normal') return;
  if (!colors || typeof colors !== 'object' || Array.isArray(colors)) return;
  const safe: PageThemeSnapshot['colors'] = {};
  for (const name of pageThemeColors) {
    const value = (colors as Record<string, unknown>)[name];
    if (typeof value === 'string' && value.length <= 512 && value.trim() && isColor(value)) safe[name] = value.trim();
  }
  // Keep the plugin's readable default if core host colors aren't ready.
  if (!safe['--smw-text-body'] || !safe['--smw-bg-panel']) return;
  return { colorScheme, colors: safe };
}
