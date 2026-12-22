import monoClientPackage from './package.json';
import { registerPageShortcut } from '../../plugin-host/ui/pageShortcut';
import { clientInject } from '../../../packages/plugin-contracts/src/client-dependencies.mjs';
import { registerPluginStyles } from '../../plugin-host/ui/styles';
import pluginStyle0 from './styles/base.css?inline';
import { registerWorkspacePlayback } from '../playback/workspace';
import { withPluginContext } from '../remote-client/vue';
import { withWorkspacePage } from '../workspace-view/page';
import { useCollection } from './useCollection';
import type {} from '../navigation';
import FavoriteMenuAction from './components/FavoriteMenuAction.vue';
import type {} from '../track-table';
import FavoriteAction from './components/TrackFavoriteActionButton.vue';
import type {} from '../workspace-view';
import type { Context } from '@deepseek-ai/cordis';
import type { Component } from 'vue';
import { registerFavoriteService } from '../favorite-service';
import type {} from '../ui-slots';
import SidebarFavoritesNavLink from './components/SidebarFavoritesNavLink.vue';

const FAVORITES_PAGE = 'page.favorites';
export const name = 'mono.favorites-manager';
export const inject = clientInject(monoClientPackage);
export async function apply(ctx: Context) {
  const navigation = ctx['mono.navigation'];
  await registerFavoriteService(ctx);
  registerPluginStyles(ctx, [{ css: pluginStyle0, order: 3 }]);
  const page = withPluginContext(withWorkspacePage(ctx['mono.workspace-view'].component, useCollection, FAVORITES_PAGE), ctx);
  const openPage = () => navigation.open(FAVORITES_PAGE);
  ctx.provide('mono.favorites.page', { component: page, open: openPage });
  registerPageShortcut(ctx, monoClientPackage.mono.plugin, 'mono.favorites.page', 'open', 'Open Favorites', openPage, 'heart');
  registerWorkspacePlayback(ctx, FAVORITES_PAGE);
  ctx.effect(() => ctx['mono.pages'].register({
    key: FAVORITES_PAGE,
    activeCollection: 'favorites',
    matches: ({ state }) => state.activeView === 'library' && state.activeCollection === 'favorites' && !state.activePlaylistId,
    resolve: (_context, params) => ({ key: FAVORITES_PAGE, props: { ...params } }),
  }));

  ctx.effect(() => ctx['mono.slots'].whenDeclared('player.favorite-actions', target => target.register({
    kind: 'list', id: name, order: 10, component: withPluginContext(FavoriteAction, ctx),
  })));
  ctx.effect(() => ctx['mono.slots'].whenDeclared('track.menu.actions', target => target.register({
    kind: 'list', id: name, order: 30, component: withPluginContext(FavoriteMenuAction, ctx),
  })));
  const tableSlots = ctx['mono.track-table'].slots;
  ctx.effect(() => tableSlots.whenDeclared('track-table.row.actions', target => target.register({
    kind: 'list', id: name, order: 10, component: withPluginContext(FavoriteAction, ctx),
  })));
  ctx.effect(() => ctx['mono.slots'].whenDeclared('navigation.favorites', target => target.register({ kind: 'single', component: SidebarFavoritesNavLink, bindings: { onOpenFavorites: openPage } })));
  ctx.effect(() => ctx['mono.slots'].whenDeclared('main.page', target => target.register({
    kind: 'keyed', key: FAVORITES_PAGE, component: page, bindings: { workspacePageKey: FAVORITES_PAGE },
  })));
}

declare module '@deepseek-ai/cordis/lib/types/context' {
  interface Context {
    'mono.favorites.page': { component: Component; open(): void };
  }
}
