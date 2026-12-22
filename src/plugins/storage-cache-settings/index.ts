import monoClientPackage from './package.json';
import { clientInject } from '../../../packages/plugin-contracts/src/client-dependencies.mjs';
import type { Context } from '@deepseek-ai/cordis';
import type { RemoteContext } from '../remote-client/service';
import { withPluginContext } from '../remote-client/vue';
import type {} from '../ui-slots';
import { createCachePanelState } from './composables/useAudioCacheSettings';
import Card from './components/PlaybackAudioCacheSettings.vue';

export const name = 'mono.storage-cache-settings';
export const inject = clientInject(monoClientPackage);

export async function apply(ctx: Context) {
  const remote = await (ctx as RemoteContext).remote.$mount({
    namespace: 'mono.file-storage-host-service',
    methods: ['cacheStatus', 'clearCache'],
    events: ['cacheChanged'],
  });
  ctx.effect(() => () => remote.$close());
  const state = createCachePanelState(ctx, remote);
  const component = withPluginContext(Card, ctx);
  ctx.effect(() => ctx['mono.slots'].whenDeclared('settings.system.extensions', slot => slot.register({
    kind: 'list', id: name, order: 5, component, bindings: { remote, state },
    children: { 'settings.storage.extensions': { kind: 'list' } },
  })));
}
