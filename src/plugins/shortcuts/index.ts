import monoClientPackage from './package.json';
import { clientInject } from '../../../packages/plugin-contracts/src/client-dependencies.mjs';
import { readSetting } from '../../plugin-host/ui/featureSettings';
import { computed } from 'vue';
import { usePlayerStore } from '../../stores/player';
import { listenForShortcuts } from './runtime';
import type { Context } from '@deepseek-ai/cordis';
import type {} from '../ui-slots';
import { bindFrontendServices, invokeBinding, savedBindings } from './services/catalog';
import { bindGlobalShortcuts, registeredGlobalBindings } from './services/globalBindings';
import type { ServiceShortcut } from './types/shortcuts';
import { normalizeShortcutValue } from './utils/shortcuts';
import { panelKey } from './utils/keyLauncherLayout';
import Card from './SettingsCard.vue';
import { withPluginContext } from '../remote-client/vue';
import { withBaseDialog } from '../base-dialog/vue';
export const name='mono.shortcuts';
export const inject=clientInject(monoClientPackage);
export function apply(ctx:Context) {
  const player=usePlayerStore();
  bindFrontendServices(ctx);
  const invoke = (binding: ServiceShortcut) => {
    void invokeBinding(binding).catch(error => { player.error = String(error); });
  };
  ctx.effect(() => bindGlobalShortcuts(ctx, invoke));
  ctx.effect(()=>listenForShortcuts({enabled:computed(()=>readSetting('enableAppShortcuts')),findServiceShortcut(key, trigger = 'keyboard') {
    return savedBindings.value.find(item => item.enabled !== false && (item.trigger ?? 'keyboard') === trigger
      && normalizeShortcutValue(item.shortcut) === key && panelKey(item)
      && !registeredGlobalBindings.value.has(item.id));
  }, invoke }));
  const Settings = withPluginContext(withBaseDialog(Card, ctx), ctx);
  ctx.effect(()=>ctx['mono.slots'].whenDeclared('settings.system.extensions',slot=>slot.register({kind:'list',id:name,order:10,component:Settings})));
}
