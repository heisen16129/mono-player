import { registerPluginStyles } from '../../../plugin-host/ui/styles';
import pluginStyle0 from './styles/theme-layout.css?inline';
import PlaylistMenuAction from './components/PlaylistMenuAction.vue';
import PlaylistCover from './components/PlaylistCover.vue';
import { registerWorkspacePlayback } from '../../playback/workspace';
import { withPluginContext } from '../../remote-client/vue';
import { withWorkspacePage } from '../../workspace-view/page';
import { useCollection } from './useCollection';
import type {} from '../../navigation';
import type {} from '../service';
import AddToPlaylistMenuAction from './components/AddToPlaylistMenuAction.vue';
import RemoveFromPlaylistMenuAction from './components/RemoveFromPlaylistMenuAction.vue';
import type {} from '../../workspace-view';
import type { Context } from '@deepseek-ai/cordis';
import type {} from '../../ui-slots';
import SidebarPlaylistCreateControl from './components/SidebarPlaylistCreateControl.vue';
import SidebarPlaylistNavList from './components/SidebarPlaylistNavList.vue';

const name = 'mono.playlist';
const PLAYLIST_PAGE = 'page.playlists';
export function registerPlaylistPage(ctx: Context) {
  registerPluginStyles(ctx, [{ css: pluginStyle0, order: 20 }]);
  ctx.effect(() => ctx['mono.slots'].whenDeclared('downloads.menu.actions', target => target.register({kind:'list',id:name+'.add',order:50,component:withPluginContext(AddToPlaylistMenuAction,ctx)})));
  const page = withPluginContext(withWorkspacePage(ctx['mono.workspace-view'].component, useCollection, PLAYLIST_PAGE, 'playlist'), ctx);
  const navigation = ctx['mono.navigation'];
  ctx.provide('mono.playlists.page', { component: page, open: (playlistId: string) => navigation.open(PLAYLIST_PAGE, { playlistId }) });
  for (const [action, order] of [['rename', 10], ['delete', 20]] as const) {
    ctx.effect(() => ctx['mono.slots'].whenDeclared('playlist.menu.actions', target => target.register({
      kind: 'list', id: name + '.' + action, order, component: withPluginContext(PlaylistMenuAction, ctx), bindings: { action },
    })));
  }
  registerWorkspacePlayback(ctx, PLAYLIST_PAGE);
  ctx.effect(() => ctx['mono.workspace-view'].slots.whenDeclared('workspace.hero.cover', target => target.register({
    kind: 'keyed', key: 'playlist', component: withPluginContext(PlaylistCover, ctx),
  })));
  ctx.effect(() => ctx['mono.pages'].register({
    key: PLAYLIST_PAGE,
    async prepareNavigation(params) {
      const playlistId = typeof params.playlistId === 'string' ? params.playlistId.trim() : '';
      if (!playlistId) return;
      const items = await ctx['mono.playlist'].playlistSummaries();
      if (items.some(item => item.id === playlistId)) return { kind: 'view', state: { activePlaylistId: playlistId } };
    },
    matches: ({ state }) => state.activeView === 'library' && Boolean(state.activePlaylistId),
    resolve: (_context, params) => ({ key: PLAYLIST_PAGE, props: { ...params } }),
  }));

  ctx.effect(() => ctx['mono.slots'].whenDeclared('track.menu.actions', target => target.register({
    kind: 'list', id: name + '.add', order: 20, component: withPluginContext(AddToPlaylistMenuAction, ctx),
  })));
  ctx.effect(() => ctx['mono.slots'].whenDeclared('track.menu.actions', target => target.register({
    kind: 'list', id: name + '.remove', order: 60, component: withPluginContext(RemoveFromPlaylistMenuAction, ctx),
  })));
  ctx.effect(() => ctx['mono.slots'].whenDeclared('navigation.playlist-create', target => target.register({ kind: 'single', component: withPluginContext(SidebarPlaylistCreateControl, ctx) })));
  ctx.effect(() => ctx['mono.slots'].whenDeclared('navigation.playlists', target => target.register({ kind: 'single', component: withPluginContext(SidebarPlaylistNavList, ctx), bindings: { onOpenPlaylist: (playlistId: string) => navigation.open(PLAYLIST_PAGE, { playlistId }) } })));
  ctx.effect(() => ctx['mono.slots'].whenDeclared('main.page', target => target.register({
    kind: 'keyed', key: PLAYLIST_PAGE, component: page, bindings: { workspacePageKey: PLAYLIST_PAGE, coverEntry: 'playlist' },
  })));
}

declare module '@deepseek-ai/cordis/lib/types/context' {
  interface Context {
    'mono.playlists.page': { component: import('vue').Component; open(id: string): void };
  }
}
