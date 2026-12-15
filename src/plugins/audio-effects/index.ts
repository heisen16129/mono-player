import type { Context } from '@deepseek-ai/cordis';
import type {} from '../ui-slots';
import type {} from '../base-dialog';
import { withBaseDialog } from '../base-dialog/vue';
import { createEqualizerClient, equalizerKey } from './services/equalizer';
import { defineComponent, h, provide } from 'vue';
import type { RemoteContext } from '../remote-client/service';
import * as contract from '../../../packages/plugin-contracts/src/audio-effects-remote.json';
import Settings from './components/AudioEffectsSettings.vue';
import PlayerEqualizerAction from './components/PlayerEqualizerAction.vue';

export const name = 'mono.audio-effects';
export const inject = ['mono.slots', 'mono.base.dialog', 'mono.remote-client', 'mono.audio-effects-host'];
export async function apply(ctx: Context) {
  const remote = await (ctx as RemoteContext).remote.$mount({ namespace: contract.serviceId, methods: ['read', 'update', 'activate', 'suspend'] });
  const host = await (ctx as RemoteContext).remote.$mount({ namespace: 'mono.audio-effects-host-service', methods: ['registerProcessor'] });
  ctx.effect(() => () => host.$close());
  const client = createEqualizerClient(remote);
  ctx.effect(() => async () => { client.stop(); await remote.$close(); });
  await client.activate();
  await host.registerProcessor({name:'Mono 效果器'});
  const component = defineComponent({ setup() { provide(equalizerKey, client); return () => h(Settings); } });
  ctx.effect(() => ctx['mono.slots'].whenDeclared('audio-effects.panels', slot => slot.register({
    kind: 'keyed', key: name, component: withBaseDialog(component, ctx),
    children: { 'audio-effects.presets': { kind: 'list' } },
  })));
  const playerAction = defineComponent({ setup() { provide(equalizerKey, client); return () => h(PlayerEqualizerAction); } });
  ctx.effect(() => ctx['mono.slots'].whenDeclared('player.actions', slot => slot.register({
    kind: 'list', id: name + '.player', order: 35, component: playerAction,
  })));
}
