import type { Context } from '@deepseek-ai/cordis';
import { defineComponent, h } from 'vue';
import type {} from '../ui-slots';
import type { RemoteContext } from '../remote-client/service';
import * as contract from '../../../packages/plugin-contracts/src/playback-behavior-remote.json';
import Card from './Card.vue';
import { withPluginContext } from '../remote-client/vue';
export const name = 'mono.playback-behavior';
export const inject = ['mono.slots', 'mono.remote-client'];
export async function apply(ctx: Context) {
  const remote = await (ctx as RemoteContext).remote.$mount({ namespace: contract.serviceId, methods: ['read', 'update'], events: ['changed'] });
  ctx.effect(() => () => remote.$close());
  const component = defineComponent({ setup() { return () => h(Card, { remote }); } });
  ctx.effect(() => ctx['mono.slots'].whenDeclared('settings.playback.behavior', slot => slot.register({ kind: 'single', component: withPluginContext(component, ctx) })));
}
