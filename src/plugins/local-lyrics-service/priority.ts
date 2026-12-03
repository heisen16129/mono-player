import type { Context } from '@deepseek-ai/cordis';
import type {} from '../../../packages/plugin-contracts/src/settings-remote';
import type {} from '../ui-slots';
import type { RemoteContext } from '../remote-client/service';
import { withPluginContext } from '../remote-client/vue';
import PrioritySelection from './PrioritySelection.vue';

const name = 'mono.local-lyrics-service';
export async function registerPrioritySettings(ctx: Context) {
  const client = (ctx as RemoteContext).remote;
  const namespace = await client.$mount({ namespace: 'mono.settings', methods: ['read', 'update'] });
  ctx.effect(() => () => namespace.$close());
  ctx.inject(['mono.slots'], slotsCtx => {
    slotsCtx.effect(() => slotsCtx['mono.slots'].whenDeclared('settings.lyrics.priorities', slot => {
      return slot.register({ kind: 'list', id: name, order: 10, component: withPluginContext(PrioritySelection, ctx) });
    }));
  });
}
