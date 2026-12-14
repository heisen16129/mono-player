import { pageThemeColors, validatePageTheme } from '../../../../packages/plugin-contracts/src/page-theme';

export function applyHostTheme(input: unknown, root = document.documentElement) {
  const theme = validatePageTheme(input, value => CSS.supports('color', value));
  if (!theme) return;
  for (const name of pageThemeColors) {
    const value = theme.colors[name];
    if (value === undefined) root.style.removeProperty(name);
    else root.style.setProperty(name, value);
  }
  root.style.colorScheme = theme.colorScheme;
  root.dataset.monoHostTheme = '';
}
