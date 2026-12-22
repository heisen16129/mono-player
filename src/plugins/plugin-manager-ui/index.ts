import monoClientPackage from './package.json';
import { registerPageShortcut } from '../../plugin-host/ui/pageShortcut';
import { clientInject } from '../../../packages/plugin-contracts/src/client-dependencies.mjs';
import { registerPluginStyles } from '../../plugin-host/ui/styles';
import pluginStyle0 from './styles/theme-layout.css?inline';
import type {} from './events';
import { withPluginContext } from '../remote-client/vue';
import { bindRuntimeEvents } from './runtimeEvents';
import type { Context } from '@deepseek-ai/cordis';
import View from './components/PluginHostManager.vue';
import type {} from '../ui-slots';
import type {} from '../storage-files';
import { withFileStorage } from '../storage-files/vue';
import NavigationEntry from './NavigationEntry.vue';
import { listHostPackages, type HostPackage } from '../../plugin-host/package-management/packages';
import { bindClientConfigChanges } from '../../plugin-host/config/clientChanges';
import { PLUGIN_CARD_ACTIONS_SLOT } from './utils/pluginPages';

const PLUGINS_PAGE = 'page.ui-plugin-manager';
export const name = 'mono.plugin-manager-ui';
export const inject = clientInject(monoClientPackage);
export async function apply(ctx: Context) {
  registerPluginStyles(ctx, [{ css: pluginStyle0, order: 12 }]);
  ctx.effect(() => ctx['mono.pages'].register({
    key: PLUGINS_PAGE,
    activeView: 'plugins',
    resolve: (_context, params) => ({ key: PLUGINS_PAGE, props: { ...params } }),
  }));

  ctx.effect(() => bindClientConfigChanges(ctx, ctx['mono.remote-client']));
  bindRuntimeEvents(ctx, ctx.get('mono.runtime-instances'));
  // Only the mounted manager scope carries the authenticated package-catalog transport.
  ctx.provide('mono.plugin-manager-ui.client-catalog', () => listHostPackages(ctx));
  const navigation = ctx['mono.navigation'];
  const openPage = () => navigation.open(PLUGINS_PAGE);
  ctx.provide('mono.plugin-manager-ui.page', { open: openPage });
  registerPageShortcut(ctx, monoClientPackage.mono.plugin, 'mono.plugin-manager-ui.page', 'open', 'Open Plugins', openPage, 'plug');
  ctx.effect(() => ctx['mono.slots'].whenDeclared('mono.navigation-menu', target =>
    target.register({ kind: 'list', id: name, order: 20, component: NavigationEntry, bindings: { onOpenPlugins: openPage } })));
  ctx.effect(() => ctx['mono.slots'].whenDeclared('main.page', target => target.register({
    kind: 'keyed', key: PLUGINS_PAGE, component: withFileStorage(withPluginContext(View, ctx), ctx['mono.storage-files']),
    children: { 'plugins.tabs': { kind: 'list' }, 'plugins.tab': { kind: 'keyed' }, 'plugins.card-control': { kind: 'keyed' }, [PLUGIN_CARD_ACTIONS_SLOT]: { kind: 'keyed' } },
  })));
}

declare module '@deepseek-ai/cordis/lib/types/context' {
  interface Context {
    'mono.plugin-manager-ui.page': { open(): void };
    'mono.plugin-manager-ui.client-catalog': () => Promise<HostPackage[]>;
  }
}
