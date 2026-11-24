import type {} from './events';
import { withPluginContext } from '../remote-client/vue';
import { bindRuntimeEvents } from './runtimeEvents';
import type { Context } from '@deepseek-ai/cordis';
import View from './components/PluginHostManager.vue';
import type {} from '../ui-slots';
import type {} from '../storage-files';
import { withFileStorage } from '../storage-files/vue';
import NavigationEntry from './NavigationEntry.vue';

export const name = 'mono.ui-plugin-manager';
export const inject = ['mono.gateway', 'mono.slots', 'mono.storage-files', 'mono.remote-client', 'mono.base-dialog'];
export async function apply(ctx: Context) {
  bindRuntimeEvents(ctx);
  ctx.effect(() => ctx['mono.slots'].whenDeclared('mono.navigation-menu', target =>
    target.register({ kind: 'list', id: name, order: 20, component: NavigationEntry })));
  ctx.effect(() => ctx['mono.slots'].whenDeclared('main.page', target => target.register({
    kind: 'keyed', key: 'page.ui-plugin-manager', component: withFileStorage(withPluginContext(View, ctx), ctx['mono.storage-files']),
  })));
}
