import { shallowRef, type ShallowRef } from 'vue';
import { openPluginPage } from '../navigation/open';
import type { NavigationService } from '../../../packages/plugin-contracts/src/navigation';
import type { Context } from '@deepseek-ai/cordis';
import type {} from '../ui-slots';
import { withPluginContext } from '../remote-client/vue';
import { withArtwork } from '../../composables/useArtworkResource';
import LibraryHeaderAction from './LibraryHeaderAction.vue';
import View from './AlbumsView.vue';

export const name = 'mono.albums-ui';
export const inject = ['mono.slots', 'mono.track-table', 'mono.library-content-layout', 'mono.search-input', 'mono.navigation'];

export function apply(ctx: Context) {
  const selectedName = shallowRef<string | null>(null);
  ctx.provide('mono.albums-ui', { selectedName, open(name: string) { selectedName.value = name; openAlbums(); } });
  const openAlbums = () => {
    openPluginPage(ctx, { isLibraryPanelMode: true });
    (ctx.get('mono.navigation') as NavigationService).libraryHome.selectAlbums(true);
  };
  ctx.effect(() => ctx['mono.slots'].whenDeclared('library.header-actions', target =>
    target.register({ kind: 'list', id: name, order: 30, component: LibraryHeaderAction, bindings: { onOpenAlbums: openAlbums } })));
  ctx.effect(() => ctx['mono.slots'].whenDeclared('artists.header-actions', target =>
    target.register({ kind: 'list', id: name, order: 30, component: LibraryHeaderAction, bindings: { onOpenAlbums: openAlbums } })));
  ctx.effect(() => ctx['mono.slots'].whenDeclared('library.albums', target =>
    target.register({ kind: 'single', component: withPluginContext(withArtwork(View, ctx), ctx) })));
}

declare module '@deepseek-ai/cordis/lib/types/context' {
  interface Context { 'mono.albums-ui': { selectedName: ShallowRef<string | null>; open(name: string): void } }
}
