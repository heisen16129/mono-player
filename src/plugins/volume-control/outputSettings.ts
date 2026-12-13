import type { Context } from '@deepseek-ai/cordis';
import { defineComponent, h } from 'vue';
import type {} from '../ui-slots';
import type { RemoteContext } from '../remote-client/service';
import { withPluginContext } from '../remote-client/vue';
import { createAudioOutputDevices } from './composables/useAudioOutputDevices';
import Card from './Card.vue';
export async function registerOutputSettings(ctx: Context) {
  const remote = await (ctx as RemoteContext).remote.$mount({ namespace: 'mono.audio-output-host-service', methods: ['listDevices', 'getState', 'selectDevice', 'setVolume', 'setMuted'], events: ['changed', 'outputDeviceFallback'] });
  ctx.effect(() => () => remote.$close());
  const devices = createAudioOutputDevices(ctx, remote);
  const component = defineComponent({ setup() { return () => h(Card, { devices }); } });
  ctx.effect(() => ctx['mono.slots'].whenDeclared('settings.playback.extensions', slot => slot.register({ kind: 'list', id: 'mono.volume-control', order: 10, component: withPluginContext(component, ctx) })));
  return remote;
}
