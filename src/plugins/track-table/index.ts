import monoClientPackage from './package.json';
import { clientInject } from '../../../packages/plugin-contracts/src/client-dependencies.mjs';
import { registerPluginStyles } from '../../plugin-host/ui/styles';
import pluginStyle0 from './styles/theme-layout.css?inline';
import { withPluginContext } from '../remote-client/vue';
import { effectScope } from 'vue';
import { usePlaybackSelection } from './usePlaybackSelection';
import { subscribeTrackUpdates } from '../track-info/subscriptions';
import { applyTrackUpdate } from '../track-info/utils/trackUpdate';
import { selectedTrack } from './selection';
import { registerTrackListSettings } from './settings';
import { createSlotRegistry } from '../ui-slots/registry';
import { createSlotRoot } from '../ui-slots/renderer';
import { withSpinnerIcon } from '../spinner-icon/vue';
import type { Context } from '@deepseek-ai/cordis';
import TrackTable from './components/TrackTable.vue';
import { createTrackNumberSettings } from './store/numbers';
import type { RemoteContext } from '../remote-client/service';

export const name = 'mono.track-table';
export const inject = clientInject(monoClientPackage);
export async function apply(ctx: Context) {
  const numbers = await createTrackNumberSettings(ctx as RemoteContext);
  registerPluginStyles(ctx, [{ css: pluginStyle0, order: 16 }]);
  const selection = effectScope();
  selection.run(usePlaybackSelection);
  ctx.effect(() => () => selection.stop());
  subscribeTrackUpdates(ctx, update => { if (selectedTrack.value) selectedTrack.value = applyTrackUpdate(selectedTrack.value, update); });
  ctx.inject(['mono.slots'], registerTrackListSettings);
  const slots = createSlotRegistry();
  const methods = ['getActionState', 'playAll', 'locateCurrentTrack'];
  slots.register('root', {
    kind: 'single',
    component: withSpinnerIcon(withPluginContext(TrackTable, ctx, methods),ctx,methods),
    children: {
      'track-table.context-menu': {kind:'chain'},
      'track-table.row.cover': { kind: 'list' },
      'track-table.row.actions': { kind: 'list' },
      'track-table.header.actions': { kind: 'list' },
    },
  });
  ctx.provide(name, { component: createSlotRoot(slots, methods) as typeof TrackTable, slots, numbers });
  ctx.effect(() => () => { selectedTrack.value = null; slots.dispose(); });
}

declare module '@deepseek-ai/cordis/lib/types/context' {
  interface Context { 'mono.track-table': { component: typeof TrackTable; slots: import('../../../packages/plugin-contracts/src/ui-slots').SlotRegistry; numbers: Awaited<ReturnType<typeof createTrackNumberSettings>> } }
}
