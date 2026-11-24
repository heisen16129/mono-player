import type { Context } from '@deepseek-ai/cordis';
import type {} from '../ui-slots';
import { withPluginContext } from '../remote-client/vue';
import { withArtwork } from '../../composables/useArtworkResource';
import LibraryHeaderAction from './LibraryHeaderAction.vue';
import View from './AlbumsView.vue';

export const name = 'mono.albums';
export const inject = ['mono.slots', 'mono.track-table', 'mono.library-content-layout', 'mono.search-input'];

export function apply(ctx: Context) {
  ctx.effect(() => ctx['mono.slots'].whenDeclared('library.header-actions', target =>
    target.register({ kind: 'list', id: name, order: 30, component: LibraryHeaderAction })));
  ctx.effect(() => ctx['mono.slots'].whenDeclared('artists.header-actions', target =>
    target.register({ kind: 'list', id: name, order: 30, component: LibraryHeaderAction })));
  ctx.effect(() => ctx['mono.slots'].whenDeclared('library.albums', target =>
    target.register({ kind: 'single', component: withPluginContext(withArtwork(View, ctx), ctx) })));
}
