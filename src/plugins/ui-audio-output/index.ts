import type { Context } from '@deepseek-ai/cordis';
import { defineComponent, h } from 'vue';
import type {} from '../ui-slots';
import type { RemoteContext } from '../remote-client/service';
import { withPluginContext } from '../remote-client/vue';
import Card from './Card.vue';
export const name = 'mono.ui-audio-output';
export const inject = ['mono.slots', 'mono.remote-client'];
export async function apply(ctx: Context) {
  const remote = await (ctx as RemoteContext).remote.$mount({ namespace: 'mono.audio-output-service', methods: ['listDevices', 'getState', 'selectDevice'], events: ['changed'] });
  ctx.effect(() => () => remote.$close());
  const component = defineComponent({ setup() { return () => h(Card, { remote }); } });
  ctx.effect(() => ctx['mono.slots'].whenDeclared('settings.playback.extensions', slot => slot.register({ kind: 'list', id: name, order: 10, component: withPluginContext(component, ctx) })));
}
