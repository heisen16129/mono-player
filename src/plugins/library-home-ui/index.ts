import monoClientPackage from './package.json';
import { registerPageShortcut } from '../../plugin-host/ui/pageShortcut';
import { clientInject } from '../../../packages/plugin-contracts/src/client-dependencies.mjs';
import { registerPluginStyles } from '../../plugin-host/ui/styles';
import pluginStyle0 from './styles/theme-layout.css?inline';
import type {} from '../navigation';
import { createLibraryHomeState } from './model';
import { withPluginContext } from '../remote-client/vue';
import type {} from '../library-content-layout';
import { withArtwork } from '../../composables/useArtworkResource';
import type { Context } from '@deepseek-ai/cordis';
import LibraryHeaderAction from './LibraryHeaderAction.vue';
import View from './LibraryHomePage.vue';
import NavigationEntry from './NavigationEntry.vue';
import type {} from '../ui-slots';

const LIBRARY_PAGE = 'page.library-home';
export const name = 'mono.library-home-ui';
export const inject = clientInject(monoClientPackage);
export function apply(ctx: Context) {
  registerPluginStyles(ctx, [{ css: pluginStyle0, order: 15 }]);
  const state = createLibraryHomeState();
  ctx.effect(() => ctx['mono.pages'].register({
    key: LIBRARY_PAGE,
    prepareNavigation(_params, snapshot) {
      const previous = state.getReturnLocation(snapshot);
      return {
        kind: 'view',
        state: { activeView: previous?.view ?? 'library', isLibraryPanelMode: true, activeFolderPath: previous?.folder ?? null },
        filter: previous?.filter,
      };
    },
    order: 100,
    matches: ({ state }) => state.activeView === 'downloads' || (state.activeView === 'library' && state.activeCollection === 'all' && state.isLibraryPanelMode && !state.activePlaylistId),
    resolve: (context, params) => ({
      key: LIBRARY_PAGE,
      props: { ...params },
      children: context.state.activeView === 'downloads' ? { detail: ctx['mono.pages'].resolve('page.downloads', context) } : undefined,
    }),
  }));

  ctx.provide('mono.library-home-ui.state', state);
  ctx.effect(() => () => state.dispose());
  // Navigation itself depends on the library state above. Wait only for the
  // page contribution, not the whole plugin, to avoid a dependency cycle.
  ctx.inject(['mono.navigation'], child => {
    const navigation = child['mono.navigation'];
    const openPage = () => navigation.open(LIBRARY_PAGE);
    child.provide('mono.library-home-ui.page', { open: openPage });
    registerPageShortcut(child, monoClientPackage.mono.plugin, 'mono.library-home-ui.page', 'open', 'Open Music Library', openPage, 'music');
    child.effect(() => child['mono.slots'].whenDeclared('library.header-actions', target =>
      target.register({ kind: 'list', id: name, order: 10, component: LibraryHeaderAction, bindings: {
        onOpenAll: () => navigation.open(child['mono.slots'].has('main.page', 'page.all-songs') ? 'page.all-songs' : LIBRARY_PAGE),
      } })));
    child.effect(() => child['mono.slots'].whenDeclared('mono.navigation-menu', target =>
      target.register({ kind: 'list', id: name, order: 10, component: NavigationEntry, bindings: { onOpenLibrary: openPage } })));
  });
  ctx.effect(() => ctx['mono.slots'].whenDeclared('main.page', target => target.register({
    kind: 'keyed', key: LIBRARY_PAGE, component: withPluginContext(withArtwork(View, ctx), ctx),
    children: { 'library.navigation': { kind: 'single' }, 'library.content': { kind: 'keyed' }, 'library.albums': { kind: 'single' } },
  })));
}

declare module '@deepseek-ai/cordis/lib/types/context' {
  interface Context {
    'mono.library-home-ui.state': import('./model').LibraryHomeState;
    'mono.library-home-ui.page': { open(): void };
  }
}
