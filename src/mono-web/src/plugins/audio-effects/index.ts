import { createEqualizerDialogActions } from './services/dialogActions';
import AudioEqualizerDialog from './components/AudioEqualizerDialog.vue';
import monoClientPackage from './package.json';
import { clientInject } from '../../../contracts/src/client-dependencies.mjs';
import type { Context } from '@deepseek-ai/cordis';
import type {} from '../ui-slots';
import type {} from '../base-dialog';
import { withBaseDialog } from '../base-dialog/vue';
import { createEqualizerClient, equalizerKey } from './services/equalizer';
import { defineComponent, h, provide, shallowRef } from 'vue';
import type { RemoteContext } from '../remote-client/service';
import * as contract from '../../../../mono-host/contracts/src/audio-effects-remote.json';
import Settings from './components/AudioEffectsSettings.vue';
import PlayerEqualizerAction from './components/PlayerEqualizerAction.vue';

export const name = 'mono.audio-effects';
export const inject = clientInject(monoClientPackage);
export async function apply(ctx: Context) {
  const remote = await (ctx as RemoteContext).remote.$mount({ namespace: contract.serviceId, methods: ['read', 'update', 'activate', 'suspend'] });
  const host = await (ctx as RemoteContext).remote.$mount({ namespace: 'mono.audio-effects-host-service', methods: ['registerProcessor'] });
  ctx.effect(() => () => host.$close());
  const client = createEqualizerClient(remote);
  ctx.effect(() => async () => { client.stop(); await remote.$close(); });
  await client.activate();
  await host.registerProcessor({name:'Mono 效果器'});
  const playerPanel = shallowRef<InstanceType<typeof PlayerEqualizerAction> | null>(null);
  const dialog = createEqualizerDialogActions(ctx, () => playerPanel.value);
  const component = defineComponent({ setup() { provide(equalizerKey, client); return () => h(Settings, { onOpen: dialog.open }); } });
  ctx.effect(() => ctx['mono.slots'].whenDeclared('audio-effects.panels', slot => slot.register({
    kind: 'keyed', key: name, component,
  })));
  const overlay = defineComponent({
    setup() {
      provide(equalizerKey, client);
      return () => dialog.isOpen.value ? h(AudioEqualizerDialog, { onClose: dialog.close }) : null;
    },
  });
  ctx.effect(() => ctx['mono.slots'].whenDeclared('shell.settings-overlays', slot => slot.register({
    kind: 'list', id: name + '.dialog', component: withBaseDialog(overlay, ctx),
    children: { 'audio-effects.presets': { kind: 'list' } },
  })));
  const playerAction = defineComponent({ setup() { provide(equalizerKey, client); return () => h(PlayerEqualizerAction, { ref: playerPanel }); } });
  ctx.effect(() => ctx['mono.slots'].whenDeclared('player.actions', slot => slot.register({
    kind: 'list', id: name + '.player', order: 35, component: playerAction, inheritSlotProps: false,
  })));
}
