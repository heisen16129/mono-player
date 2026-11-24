export const themeProperties = ['--smw-bg-panel','--smw-bg-input','--smw-bg-workspace','--smw-border','--smw-border-soft','--smw-text-primary','--smw-text-body','--smw-text-secondary','--smw-button-primary'] as const;
export function captureThemeAppearance(root: HTMLElement) {
  const style=getComputedStyle(root);
  return {properties:Object.fromEntries(themeProperties.map(name=>[name,style.getPropertyValue(name).trim()])),colorScheme:style.colorScheme};
}
