import monoClientPackage from './package.json';
import { registerPageShortcut } from '../../plugin-host/ui/pageShortcut';
import { clientInject } from '../../../packages/plugin-contracts/src/client-dependencies.mjs';
import type {} from '../navigation';
import type { Context } from '@deepseek-ai/cordis';
import type {} from '../ui-slots';
import { withPluginContext } from '../remote-client/vue';
import { withArtwork } from '../../composables/useArtworkResource';
import LibraryHeaderAction from './LibraryHeaderAction.vue';
import View from './AlbumsView.vue';
import { createAlbumViewState, type AlbumViewState } from './state';

const ALBUMS_PAGE = 'page.albums';
export const name = 'mono.albums-ui';
export const inject = clientInject(monoClientPackage);

export function apply(ctx: Context) {
  const navigation = ctx['mono.navigation'];
  const albums = createAlbumViewState(albumName => navigation.open(ALBUMS_PAGE, albumName === undefined ? {} : { albumName }));
  ctx.provide('mono.albums-ui', albums);
  const openPage = albums.show;
  ctx.provide('mono.albums-ui.page', { show: openPage });
  registerPageShortcut(ctx, monoClientPackage.mono.plugin, 'mono.albums-ui.page', 'show', 'Open Albums', openPage, 'album');
  ctx.effect(() => ctx['mono.pages'].register({ key: ALBUMS_PAGE,
    prepareNavigation(params) {
      if (params.albumName !== albums.locateRequest.value?.name || typeof params.albumName !== 'string') {
        albums.locateRequest.value = null;
      }
      return {
        kind: 'view',
        state: { isLibraryPanelMode: true },
        afterOpen: () => navigation.libraryHome.selectAlbums(true),
      };
    },
    resolve: (_context, props) => ({ key: ALBUMS_PAGE, props }),
  }));
  ctx.effect(() => ctx['mono.slots'].whenDeclared('library.header-actions', target =>
    target.register({ kind: 'list', id: name, order: 30, component: LibraryHeaderAction, bindings: { onOpenAlbums: openPage } })));
  ctx.effect(() => ctx['mono.slots'].whenDeclared('artists.header-actions', target =>
    target.register({ kind: 'list', id: name, order: 30, component: LibraryHeaderAction, bindings: { onOpenAlbums: openPage } })));
  ctx.effect(() => ctx['mono.slots'].whenDeclared('library.albums', target =>
    target.register({ kind: 'single', component: withPluginContext(withArtwork(View, ctx), ctx) })));
}

declare module '@deepseek-ai/cordis/lib/types/context' {
  interface Context {
    'mono.albums-ui': AlbumViewState;
    'mono.albums-ui.page': Pick<AlbumViewState, 'show'>;
  }
}
