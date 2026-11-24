import type {} from '../search-input';
import type {} from '../library-content-layout';
import { withDefaultCover } from '../default-cover/vue';
import { withPluginContext } from '../remote-client/vue';
import type {} from '../track-table';
import { withArtwork } from '../../composables/useArtworkResource';
import type { Context } from '@deepseek-ai/cordis';
import LibraryHeaderAction from './LibraryHeaderAction.vue';
import type {} from '../ui-slots';
import View from './AppArtistsPageOutlet.vue';

export const name = 'mono.artists';
export const inject = ['mono.search-input', 'mono.library-content-layout', 'mono.default-cover', 'mono.track-table', 'mono.slots'];
export function apply(ctx: Context) {
  const ViewWithDefaultCover = withDefaultCover(View, ctx);

  ctx.effect(() => ctx['mono.slots'].whenDeclared('library.header-actions', target => target.register({ kind: 'list', id: name, order: 20, component: LibraryHeaderAction })));
  ctx.effect(() => ctx['mono.slots'].whenDeclared('main.page', target => target.register({
    kind: 'keyed', key: 'page.artists', component: withPluginContext(withArtwork(ViewWithDefaultCover, ctx), ctx),
    children: { 'artists.navigation': { kind: 'single' } },
  })));
}
