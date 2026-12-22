import monoClientPackage from './package.json';
import { clientInject } from '../../../packages/plugin-contracts/src/client-dependencies.mjs';
import { registerPluginStyles } from '../../plugin-host/ui/styles';
import pluginStyle0 from './styles/theme-layout.css?inline';
import pluginStyle1 from './styles/responsive.css?inline';
import { createSlotRegistry } from '../ui-slots/registry';
import { createSlotRoot } from '../ui-slots/renderer';
import CollectionCover from './components/CollectionCover.vue';
import type {} from '../search-input';
import type {} from '../folder-cover';
import { withEmptyState } from '../empty-state/vue';
import { withDefaultCover } from '../default-cover/vue';
import { withPluginContext } from '../remote-client/vue';
import type {} from '../track-table';
import { withArtwork } from '../../composables/useArtworkResource';
import type { Context } from '@deepseek-ai/cordis';
import WorkspaceView from './WorkspaceView.vue';
import type {} from '../ui-slots';

export const name = 'mono.workspace-view';
export const inject = clientInject(monoClientPackage);
export function apply(ctx: Context) {
  registerPluginStyles(ctx, [{ css: pluginStyle0, order: 8 }, { css: pluginStyle1, order: 37 }]);
  const WorkspaceViewWithDefaultCover = withEmptyState(withDefaultCover(WorkspaceView, ctx), ctx);

  const slots = createSlotRegistry();
  slots.register('root', { kind: 'single', component: withPluginContext(withArtwork(WorkspaceViewWithDefaultCover, ctx), ctx),
    children: { 'workspace.hero.actions': { kind: 'list' }, 'workspace.hero.cover': { kind: 'keyed' } },
  });
  slots.register('workspace.hero.cover', { kind: 'keyed', key: 'default', component: withPluginContext(CollectionCover, ctx) });
  ctx.effect(() => () => slots.dispose());
  ctx.provide('mono.workspace-view', {
    slots,
    component: createSlotRoot(slots),
  });
}

declare module '@deepseek-ai/cordis/lib/types/context' {
  interface Context {
    'mono.workspace-view': {
      slots: import('../../../packages/plugin-contracts/src/ui-slots').SlotRegistry;
      component: import('vue').Component;
    };
  }
}
