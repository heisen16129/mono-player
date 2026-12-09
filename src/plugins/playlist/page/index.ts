import { registerPluginStyles } from '../../../plugin-host/ui/styles';
import pluginStyle0 from './styles/theme-layout.css?inline';
import PlaylistMenuAction from './components/PlaylistMenuAction.vue';
import PlaylistCover from './components/PlaylistCover.vue';
import { registerWorkspacePlayback } from '../../playback/workspace';
import { withPluginContext } from '../../remote-client/vue';
import { withWorkspacePage } from '../../workspace-view/page';
import { useCollection } from './useCollection';
import { openPluginPage } from '../../navigation/open';
import AddToPlaylistMenuAction from './components/AddToPlaylistMenuAction.vue';
import RemoveFromPlaylistMenuAction from './components/RemoveFromPlaylistMenuAction.vue';
import type {} from '../../workspace-view';
import type { Context } from '@deepseek-ai/cordis';
import type {} from '../../ui-slots';
import SidebarPlaylistCreateControl from './components/SidebarPlaylistCreateControl.vue';
import SidebarPlaylistNavList from './components/SidebarPlaylistNavList.vue';

const name = 'mono.playlist';
export function registerPlaylistPage(ctx: Context) {
  registerPluginStyles(ctx, [{ css: pluginStyle0, order: 20 }]);
  ctx.effect(() => ctx['mono.slots'].whenDeclared('downloads.menu.actions', target => target.register({kind:'list',id:name+'.add',order:50,component:withPluginContext(AddToPlaylistMenuAction,ctx)})));
  const page = withPluginContext(withWorkspacePage(ctx['mono.workspace-view'].component, useCollection, 'page.playlists', 'playlist'), ctx);
  const open = (id: string) => openPluginPage(ctx, { activePlaylistId: id });
  ctx.provide('mono.playlists.page', { component: page, open });
  for (const [action, order] of [['rename', 10], ['delete', 20]] as const) {
    ctx.effect(() => ctx['mono.slots'].whenDeclared('playlist.menu.actions', target => target.register({
      kind: 'list', id: name + '.' + action, order, component: withPluginContext(PlaylistMenuAction, ctx), bindings: { action },
    })));
  }
  registerWorkspacePlayback(ctx, 'page.playlists');
  ctx.effect(() => ctx['mono.workspace-view'].slots.whenDeclared('workspace.hero.cover', target => target.register({
    kind: 'keyed', key: 'playlist', component: withPluginContext(PlaylistCover, ctx),
  })));
  ctx.effect(() => ctx['mono.pages'].register({
    key: 'page.playlists',
    matches: ({ state }) => state.activeView === 'library' && Boolean(state.activePlaylistId),
    resolve: (_context, params) => ({ key: 'page.playlists', props: { ...params } }),
  }));

  ctx.effect(() => ctx['mono.slots'].whenDeclared('track.menu.actions', target => target.register({
    kind: 'list', id: name + '.add', order: 20, component: withPluginContext(AddToPlaylistMenuAction, ctx),
  })));
  ctx.effect(() => ctx['mono.slots'].whenDeclared('track.menu.actions', target => target.register({
    kind: 'list', id: name + '.remove', order: 60, component: withPluginContext(RemoveFromPlaylistMenuAction, ctx),
  })));
  ctx.effect(() => ctx['mono.slots'].whenDeclared('navigation.playlist-create', target => target.register({ kind: 'single', component: withPluginContext(SidebarPlaylistCreateControl, ctx) })));
  ctx.effect(() => ctx['mono.slots'].whenDeclared('navigation.playlists', target => target.register({ kind: 'single', component: withPluginContext(SidebarPlaylistNavList, ctx), bindings: { onOpenPlaylist: open } })));
  ctx.effect(() => ctx['mono.slots'].whenDeclared('main.page', target => target.register({
    kind: 'keyed', key: 'page.playlists', component: page, bindings: { workspacePageKey: 'page.playlists', coverEntry: 'playlist' },
  })));
}

declare module '@deepseek-ai/cordis/lib/types/context' {
  interface Context {
    'mono.playlists.page': { component: import('vue').Component; open(id: string): ReturnType<typeof openPluginPage> };
  }
}
