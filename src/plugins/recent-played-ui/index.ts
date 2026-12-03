import { withPluginContext } from '../remote-client/vue';
import { registerWorkspacePlayback } from '../playback/workspace';
import { withWorkspacePage } from '../workspace-view/page';
import { useCollection } from './useCollection';
import { openPluginPage } from '../navigation/open';
import type {} from '../workspace-view';
import type {} from '../ui-slots';
import type { Context } from '@deepseek-ai/cordis';
import Entry from './NavigationEntry.vue';
export const name = 'mono.recent-played-ui';
export const inject = ['mono.pages', 'mono.slots', 'mono.workspace-view'];
export function apply(ctx: Context) {
  const page = withPluginContext(withWorkspacePage(ctx['mono.workspace-view'].component, useCollection, 'page.recent-played'), ctx);
  registerWorkspacePlayback(ctx, 'page.recent-played');
  ctx.effect(() => ctx['mono.pages'].register({
    key: 'page.recent-played',
    matches: ({ state }) => state.activeView === 'library' && !state.isLibraryPanelMode && !state.activePlaylistId && state.activeCollection === 'all' && state.activeLibraryFilter === 'recentPlayed',
    resolve: (_context, params) => ({ key: 'page.recent-played', props: { ...params } }),
  }));

  ctx.effect(() => ctx['mono.slots'].whenDeclared('library.navigation-actions', target => target.register({ kind: 'list', id: name, order: 30, component: Entry, bindings: { onOpenRecentPlayed: () => openPluginPage(ctx, { isLibraryPanelMode: true }, 'recentPlayed') } })));
  ctx.effect(() => ctx['mono.slots'].whenDeclared('main.page', target => target.register({
    kind: 'keyed', key: 'page.recent-played', component: page, bindings: { workspacePageKey: 'page.recent-played' },
  })));
  ctx.effect(() => ctx['mono.slots'].whenDeclared('library.content', target => target.register({
    kind: 'keyed', key: 'page.recent-played', component: page, bindings: { workspacePageKey: 'page.recent-played' },
  })));
}
