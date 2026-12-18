import { registerPluginStyles } from '../../plugin-host/ui/styles';
import pluginStyle0 from './styles/theme-layout.css?inline';
import { openPluginPage } from '../navigation/open';
import type {} from './events';
import { withPluginContext } from '../remote-client/vue';
import { bindRuntimeEvents } from './runtimeEvents';
import type { Context } from '@deepseek-ai/cordis';
import View from './components/PluginHostManager.vue';
import type {} from '../ui-slots';
import type {} from '../storage-files';
import { withFileStorage } from '../storage-files/vue';
import NavigationEntry from './NavigationEntry.vue';
import { getPluginManagerState } from './services/state';

export const name = 'mono.plugin-manager-ui';
export const inject = ['mono.pages', 'mono.remote-client', 'mono.slots', 'mono.storage-files', 'mono.base.dialog'];
export async function apply(ctx: Context) {
  registerPluginStyles(ctx, [{ css: pluginStyle0, order: 12 }]);
  ctx.effect(() => ctx['mono.pages'].register({
    key: 'page.ui-plugin-manager',
    matches: ({ state }) => state.activeView === 'plugins',
    resolve: (_context, params) => ({ key: 'page.ui-plugin-manager', props: { ...params } }),
  }));

  bindRuntimeEvents(ctx, ctx['mono.runtime-instances']);
  getPluginManagerState(ctx);
  ctx.effect(() => ctx['mono.slots'].whenDeclared('mono.navigation-menu', target =>
    target.register({ kind: 'list', id: name, order: 20, component: NavigationEntry, bindings: { onOpenPlugins: () => openPluginPage(ctx, { activeView: 'plugins' }, 'all') } })));
  ctx.effect(() => ctx['mono.slots'].whenDeclared('main.page', target => target.register({
    kind: 'keyed', key: 'page.ui-plugin-manager', component: withFileStorage(withPluginContext(View, ctx), ctx['mono.storage-files']),
    children: { 'plugins.tabs': { kind: 'list' }, 'plugins.tab': { kind: 'keyed' }, 'plugins.card-control': { kind: 'keyed' }, 'plugins.shell-action': { kind: 'keyed' } },
  })));
}
