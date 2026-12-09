import { registerPluginStyles } from '../../plugin-host/ui/styles';
import pluginStyle0 from './styles/base.css?inline';
import { registerWorkspacePlayback } from '../playback/workspace';
import { withPluginContext } from '../remote-client/vue';
import { withWorkspacePage } from '../workspace-view/page';
import { useCollection } from './useCollection';
import { openPluginPage } from '../navigation/open';
import FavoriteMenuAction from './components/FavoriteMenuAction.vue';
import type {} from '../track-table';
import FavoriteAction from './components/TrackFavoriteActionButton.vue';
import FavoriteHeader from './components/FavoriteColumnHeader.vue';
import type {} from '../workspace-view';
import type { Context } from '@deepseek-ai/cordis';
import type { Component } from 'vue';
import { registerFavoriteService } from '../favorite-service';
import type {} from '../ui-slots';
import SidebarFavoritesNavLink from './components/SidebarFavoritesNavLink.vue';

export const name = 'mono.favorites-manager';
export const inject = ['mono.pages', 'mono.slots', 'mono.workspace-view', 'mono.track-table', 'mono.navigation', 'mono.track-context-menu', 'mono.remote-client'];
export async function apply(ctx: Context) {
  await registerFavoriteService(ctx);
  registerPluginStyles(ctx, [{ css: pluginStyle0, order: 3 }]);
  const page = withPluginContext(withWorkspacePage(ctx['mono.workspace-view'].component, useCollection, 'page.favorites'), ctx);
  const open = () => openPluginPage(ctx, { activeCollection: 'favorites' }, 'all');
  ctx.provide('mono.favorites.page', { component: page, open });
  registerWorkspacePlayback(ctx, 'page.favorites');
  ctx.effect(() => ctx['mono.pages'].register({
    key: 'page.favorites',
    matches: ({ state }) => state.activeView === 'library' && state.activeCollection === 'favorites' && !state.activePlaylistId,
    resolve: (_context, params) => ({ key: 'page.favorites', props: { ...params } }),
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
  ctx.effect(() => tableSlots.whenDeclared('track-table.header.actions', target => target.register({
    kind: 'list', id: name, order: 10, component: FavoriteHeader,
  })));
  ctx.effect(() => ctx['mono.slots'].whenDeclared('navigation.favorites', target => target.register({ kind: 'single', component: SidebarFavoritesNavLink, bindings: { onOpenFavorites: open } })));
  ctx.effect(() => ctx['mono.slots'].whenDeclared('main.page', target => target.register({
    kind: 'keyed', key: 'page.favorites', component: page, bindings: { workspacePageKey: 'page.favorites' },
  })));
}

declare module '@deepseek-ai/cordis/lib/types/context' {
  interface Context {
    'mono.favorites.page': { component: Component; open(): ReturnType<typeof openPluginPage> };
  }
}
