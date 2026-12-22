import monoClientPackage from './package.json';
import { registerPageShortcut } from '../../plugin-host/ui/pageShortcut';
import { clientInject } from '../../../packages/plugin-contracts/src/client-dependencies.mjs';
import { registerPluginStyles } from '../../plugin-host/ui/styles';
import pluginStyle0 from './styles/theme-layout.css?inline';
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

const ARTISTS_PAGE = 'page.artists';
export const name = 'mono.artists-ui';
export const inject = clientInject(monoClientPackage);
export function apply(ctx: Context) {
  const navigation = ctx['mono.navigation'];
  const openPage = () => navigation.open(ARTISTS_PAGE);
  ctx.provide('mono.artists-ui', { open: (artistName?: string) => navigation.open(ARTISTS_PAGE, { artistName }) });
  registerPageShortcut(ctx, monoClientPackage.mono.plugin, 'mono.artists-ui', 'open', 'Open Artists', openPage, 'artist');
  registerPluginStyles(ctx, [{ css: pluginStyle0, order: 10 }]);
  ctx.effect(() => ctx['mono.pages'].register({
    key: ARTISTS_PAGE,
    prepareNavigation(params, snapshot) {
      const artistName = typeof params.artistName === 'string' ? params.artistName : null;
      navigation.libraryHome.rememberLocation(snapshot);
      return {
        kind: 'view',
        state: { activeView: 'artists', activeArtistName: artistName, isLibraryPanelMode: artistName !== null && snapshot.isLibraryPanelMode },
      };
    },
    matches: ({ state }) => state.activeView === 'artists',
    resolve: (_context, params) => ({ key: ARTISTS_PAGE, props: { ...params } }),
  }));

  const ViewWithDefaultCover = withDefaultCover(View, ctx);

  ctx.effect(() => ctx['mono.slots'].whenDeclared('library.header-actions', target => target.register({ kind: 'list', id: name, order: 20, component: LibraryHeaderAction, bindings: { onOpenArtists: openPage } })));
  ctx.effect(() => ctx['mono.slots'].whenDeclared('main.page', target => target.register({
    kind: 'keyed', key: ARTISTS_PAGE, component: withPluginContext(withArtwork(ViewWithDefaultCover, ctx), ctx),
    children: { 'artists.navigation': { kind: 'single' } },
  })));
}

declare module '@deepseek-ai/cordis/lib/types/context' {
  interface Context { 'mono.artists-ui': { open(artistName?: string): void } }
}
