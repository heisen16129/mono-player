import { withPluginContext } from '../remote-client/vue';
import type {} from '../folder-cover';
import { withEmptyState } from '../empty-state/vue';
import { withDefaultCover } from '../default-cover/vue';
import { withArtwork } from '../../composables/useArtworkResource';
import type { Context } from '@deepseek-ai/cordis';
import type {} from '../ui-slots';
import View from './LibraryPanel.vue';
export const name = 'mono.library-panel';
export const inject = ['mono.folder-cover', 'mono.empty-state', 'mono.default-cover', 'mono.slots'];
export function apply(ctx: Context) {
  const ViewWithDefaultCover = withEmptyState(withDefaultCover(View, ctx), ctx);

  ctx.effect(() => ctx['mono.slots'].whenDeclared('library.navigation', target => target.register({ kind: 'single', component: withPluginContext(withArtwork(ViewWithDefaultCover, ctx), ctx), children: { 'library.header-actions': { kind: 'list' }, 'library.folder-header': { kind: 'single' } } })));
}
