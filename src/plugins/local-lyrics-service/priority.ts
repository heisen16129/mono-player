import type { Context } from '@deepseek-ai/cordis';
import type {} from '../../../packages/plugin-contracts/src/settings-remote';
import type {} from '../ui-slots';
import { withPluginContext } from '../remote-client/vue';
import PrioritySelection from './PrioritySelection.vue';

const name = 'mono.local-lyrics-service';
export function registerPrioritySettings(ctx: Context) {
  ctx.inject(['mono.slots'], slotsCtx => {
    slotsCtx.effect(() => slotsCtx['mono.slots'].whenDeclared('settings.lyrics.priorities', slot => {
      return slot.register({ kind: 'list', id: name, order: 10, component: withPluginContext(PrioritySelection, ctx) });
    }));
  });
}
