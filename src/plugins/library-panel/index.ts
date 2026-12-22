import monoClientPackage from './package.json';
import { clientInject } from '../../../packages/plugin-contracts/src/client-dependencies.mjs';
import { registerPluginStyles } from '../../plugin-host/ui/styles';
import pluginStyle0 from './styles/theme-layout.css?inline';
import pluginStyle1 from './styles/responsive-layout.css?inline';
import { withPluginContext } from '../remote-client/vue';
import type {} from '../folder-cover';
import { withEmptyState } from '../empty-state/vue';
import { withDefaultCover } from '../default-cover/vue';
import { withArtwork } from '../../composables/useArtworkResource';
import type { Context } from '@deepseek-ai/cordis';
import type {} from '../ui-slots';
import View from './LibraryPanel.vue';
export const name = 'mono.library-panel';
export const inject = clientInject(monoClientPackage);
export function apply(ctx: Context) {
  registerPluginStyles(ctx, [{ css: pluginStyle0, order: 6 }, { css: pluginStyle1, order: 28 }]);
  const ViewWithDefaultCover = withEmptyState(withDefaultCover(View, ctx), ctx);

  ctx.effect(() => ctx['mono.slots'].whenDeclared('library.navigation', target => target.register({ kind: 'single', component: withPluginContext(withArtwork(ViewWithDefaultCover, ctx), ctx), children: { 'library.header-actions': { kind: 'list' }, 'library.navigation-actions': { kind: 'list' }, 'library.folders': { kind: 'single' } } })));
}
