import { defineComponent, h } from 'vue';
import type { Context } from '@deepseek-ai/cordis';
import type {} from '../../../packages/plugin-contracts/src/settings-remote';
import type {} from '../ui-slots';
import type { RemoteContext } from '../remote-client/service';
import { withPluginContext } from '../remote-client/vue';
import Card from './Card.vue';

export const name = 'mono.local-lyric-priority';
export const inject = ['mono.slots', 'mono.remote-client'];
export async function apply(ctx: Context) {
  const remote = await (ctx as RemoteContext).remote.$mount({ namespace: 'mono.settings', methods: ['read', 'update'] });
  ctx.effect(() => () => remote.$close());
  ctx.effect(() => ctx['mono.slots'].whenDeclared('settings.lyrics.extensions', slot => {
    const remove = ([undefined, 'music', 'lyrics'] as const).map((capability, order) => slot.register({
      kind: 'list', id: capability ? name + '.' + capability : name, order,
      component: withPluginContext(defineComponent(() => () => h(Card, { capability })), ctx),
    }));
    return () => remove.forEach(dispose => dispose());
  }));
}
