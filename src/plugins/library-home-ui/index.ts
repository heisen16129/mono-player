import { registerPluginStyles } from '../../plugin-host/ui/styles';
import pluginStyle0 from './styles/theme-layout.css?inline';
import type { NavigationService } from '../../../packages/plugin-contracts/src/navigation';
import { openPluginPage } from '../navigation/open';
import { createLibraryHomeState } from './model';
import { withPluginContext } from '../remote-client/vue';
import type {} from '../library-content-layout';
import { withArtwork } from '../../composables/useArtworkResource';
import type { Context } from '@deepseek-ai/cordis';
import LibraryHeaderAction from './LibraryHeaderAction.vue';
import View from './LibraryHomePage.vue';
import NavigationEntry from './NavigationEntry.vue';
import type {} from '../ui-slots';

export const name = 'mono.library-home-ui';
export const inject = ['mono.pages', 'mono.library-content-layout', 'mono.library','mono.slots'];
export function apply(ctx: Context) {
  registerPluginStyles(ctx, [{ css: pluginStyle0, order: 15 }]);
  ctx.effect(() => ctx['mono.pages'].register({
    key: 'page.library-home',
    order: 100,
    matches: ({ state }) => state.activeView === 'downloads' || (state.activeView === 'library' && state.activeCollection === 'all' && state.isLibraryPanelMode && !state.activePlaylistId),
    resolve: (context, params) => ({
      key: 'page.library-home',
      props: { ...params },
      children: context.state.activeView === 'downloads' ? { detail: ctx['mono.pages'].resolve('page.downloads', context) } : undefined,
    }),
  }));

  const state = createLibraryHomeState();
  ctx.provide('mono.library-home-ui.state', state);
  ctx.effect(() => () => state.dispose());
  ctx.effect(() => ctx['mono.slots'].whenDeclared('library.header-actions', target => target.register({ kind: 'list', id: name, order: 10, component: LibraryHeaderAction, bindings: { onOpenAll: () => openPluginPage(ctx, { isLibraryPanelMode: true }, 'all') } })));
  ctx.effect(() => ctx['mono.slots'].whenDeclared('mono.navigation-menu', target =>
    target.register({ kind: 'list', id: name, order: 10, component: NavigationEntry, bindings: { onOpenLibrary: () => (ctx.get('mono.navigation') as NavigationService).openLibraryView() } })));
  ctx.effect(() => ctx['mono.slots'].whenDeclared('main.page', target => target.register({
    kind: 'keyed', key: 'page.library-home', component: withPluginContext(withArtwork(View, ctx), ctx),
    children: { 'library.navigation': { kind: 'single' }, 'library.content': { kind: 'keyed' }, 'library.albums': { kind: 'single' } },
  })));
}

declare module '@deepseek-ai/cordis/lib/types/context' {
  interface Context { 'mono.library-home-ui.state': import('./model').LibraryHomeState }
}
