import type { UiThemeSelection, UiThemeRenderer } from '../../../packages/plugin-contracts/src/ui-theme';

export function createUiTheme(root: HTMLElement): UiThemeRenderer & { dispose(): void } {
  const previousTheme = root.dataset.theme;
  const previousVariables = new Map<string, { value: string; priority: string }>();
  let active = true;

  function clearVariables() {
    for (const [name, previous] of previousVariables) {
      if (previous.value) root.style.setProperty(name, previous.value, previous.priority);
      else root.style.removeProperty(name);
    }
    previousVariables.clear();
  }

  function setVariable(name: string, value: string) {
    if (!previousVariables.has(name)) previousVariables.set(name, {
      value: root.style.getPropertyValue(name), priority: root.style.getPropertyPriority(name),
    });
    root.style.setProperty(name, value);
  }

  return {
    apply(selection: UiThemeSelection) {
      if (!active) throw new Error('UI theme service has stopped');
      clearVariables();
      const custom = selection.id.startsWith('custom:');
      root.dataset.theme = custom ? 'custom' : selection.id;
      if (!custom) return;
      for (const [name, value] of Object.entries(selection.variables ?? {})) setVariable(name, value);
      if (typeof selection.backgroundOpacity === 'number') {
        setVariable('--smw-theme-bg-opacity', String(selection.backgroundOpacity));
      }
    },
    dispose() {
      if (!active) return;
      active = false;
      clearVariables();
      if (previousTheme === undefined) delete root.dataset.theme;
      else root.dataset.theme = previousTheme;
    },
  };
}
