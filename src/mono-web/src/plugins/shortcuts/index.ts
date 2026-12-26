import monoClientPackage from './package.json';
import { clientInject } from '../../../contracts/src/client-dependencies.mjs';
import { usePlayerStore } from '../../stores/player';
import { listenForShortcuts } from './runtime';
import type { Context } from '@deepseek-ai/cordis';
import type {} from '../ui-slots';
import { bindFrontendServices, invokeBinding, savedBindings, shortcutEnabled } from './services/catalog';
import { bindGlobalShortcuts, nativeHandledBindings } from './services/globalBindings';
import type { ServiceShortcut } from './types/shortcuts';
import { normalizeShortcutValue } from './utils/shortcuts';
import { panelKey } from './utils/keyLauncherLayout';
import Card from './SettingsCard.vue';
import KeyLauncherPanel from './components/KeyLauncherPanel.vue';
import { provideShortcutPanel } from './services/panel';
import { defineComponent, h } from 'vue';
import { withPluginContext } from '../remote-client/vue';
import { withBaseDialog } from '../base-dialog/vue';
export const name='mono.shortcuts';
export const inject=clientInject(monoClientPackage);
export function apply(ctx:Context) {
  const player=usePlayerStore();
  const panel = provideShortcutPanel(ctx);
  bindFrontendServices(ctx);
  const invoke = (binding: ServiceShortcut) => {
    void invokeBinding(binding).catch(error => { player.error = String(error); });
  };
  ctx.effect(() => bindGlobalShortcuts(ctx, invoke));
  ctx.effect(()=>listenForShortcuts({enabled:shortcutEnabled,findServiceShortcut(key, trigger = 'keyboard') {
    return savedBindings.value.find(item => item.enabled !== false && (item.trigger ?? 'keyboard') === trigger
      && normalizeShortcutValue(item.shortcut) === key && panelKey(item)
      && !nativeHandledBindings.value.has(item.id));
  }, invoke }));
  const Settings = withPluginContext(withBaseDialog(Card, ctx), ctx);
  const Overlay = defineComponent({ setup: () => () => panel.isOpen.value ? h(KeyLauncherPanel, { onClose: panel.close }) : null });
  ctx.effect(() => ctx['mono.slots'].whenDeclared('shell.settings-overlays', slot => slot.register({
    kind: 'list', id: name + '.panel', component: withPluginContext(withBaseDialog(Overlay, ctx), ctx),
  })));
  ctx.effect(()=>ctx['mono.slots'].whenDeclared('settings.system.extensions',slot=>slot.register({kind:'list',id:name,order:10,component:Settings})));
}
