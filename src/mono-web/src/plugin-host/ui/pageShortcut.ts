import type { Context } from '@deepseek-ai/cordis';
import { registerFrontendShortcut } from './shortcutActions';

export function registerPageShortcut(
  ctx: Context,
  plugin: { id: string; name: string },
  serviceId: string,
  method: string,
  defaultLabel: string,
  open: () => void,
  icon?: string,
) {
  ctx.effect(() => registerFrontendShortcut(ctx, {
    pluginId: plugin.id,
    pluginName: plugin.name,
    serviceId,
    method,
    contract: {
      shortcut: { id: 'open-page', labelKey: 'shortcuts.openPage', label: defaultLabel, icon },
    },
    invoke() {
      open();
      return null;
    },
  }));
}
