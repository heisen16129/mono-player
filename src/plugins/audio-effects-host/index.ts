import monoClientPackage from './package.json';
import { clientInject } from '../../../packages/plugin-contracts/src/client-dependencies.mjs';
import { defineComponent, h } from 'vue';
import type {} from '../ui-slots';
import Settings from './Settings.vue';
import { createPanelSnapshot } from '../ui-settings/panelSnapshot';
import type { AudioHostState } from './types';
import type { Context } from '@deepseek-ai/cordis';
import type { RemoteContext } from '../remote-client/service';
import * as contract from '../../../packages/plugin-contracts/src/audio-effects-host-remote.json';
export const name = 'mono.audio-effects-host';
export const inject = clientInject(monoClientPackage);
export async function apply(ctx: Context) {
  const remote = await (ctx as RemoteContext).remote.$mount({ namespace: contract.serviceId, methods: ['activate', 'suspend', 'getState', 'selectProcessor', 'setEnabled'], events: ['changed'] });
  ctx.effect(() => () => remote.$close());
  await remote.activate({});
  ctx.provide('mono.audio-effects-host', true);
  const snapshot = createPanelSnapshot<AudioHostState>(ctx, 'playback', {
    id: 'mono.audio-effects-host',
    load: () => remote.getState({}),
    async subscribe(change, disconnected) {
      const sub = await remote.$subscribe('changed', () => change());
      void sub.done.catch(disconnected);
      return () => sub.close();
    },
  });
  const component = defineComponent({ setup() { return () => h(Settings, { snapshot }); } });
  ctx.effect(() => ctx['mono.slots'].whenDeclared('settings.playback.extensions', slot => slot.register({
    kind: 'list', id: name, order: 3, component, children: { 'audio-effects.panels': { kind: 'keyed' } },
  })));
}
