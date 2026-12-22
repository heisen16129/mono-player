import monoClientPackage from './package.json';
import { clientInject } from '../../../packages/plugin-contracts/src/client-dependencies.mjs';
import type { Context } from '@deepseek-ai/cordis';
import { defineAsyncComponent, ref } from 'vue';
import type {} from '../ui-slots';
import { withPluginContext } from '../remote-client/vue';
import { connectPluginPageTab } from '../plugin-manager-ui/contribution';
import MarketCardControl from './MarketCardControl.vue';
import { bindMarketActivation } from './activation';
const manifest = monoClientPackage.mono.plugin;

export const name = manifest.id;
export const inject = clientInject(monoClientPackage);
const Market = defineAsyncComponent(() => import('./PluginMarketPanel.vue'));
export function apply(ctx: Context) {
  const slots = ctx['mono.slots'];
  const panel = withPluginContext(Market, ctx);
  const activation = bindMarketActivation(
    { getItem: key => localStorage.getItem(key), setItem: (key, value) => localStorage.setItem(key, value) },
    () => connectPluginPageTab(slots, { id: name, labelKey: 'ui.plugins.market', order: 10, searchLabelKey: 'ui.plugins.market.search' }, panel),
  );
  const enabled = ref(activation.enabled());
  function toggle() {
    activation.setEnabled(!enabled.value);
    enabled.value = activation.enabled();
  }
  ctx.effect(() => () => activation.dispose());
  ctx.effect(() => slots.whenDeclared('plugins.card-control', target => target.register({
    kind: 'keyed', key: name, component: MarketCardControl, bindings: { control: { enabled, toggle } },
  })));
}
