import { withPluginContext } from '../remote-client/vue';
import { registerWorkspacePlayback } from '../playback/workspace';
import { withWorkspacePage } from '../workspace-view/page';
import { useCollection } from './useCollection';
import { openPluginPage } from '../navigation/open';
import type {} from '../workspace-view';
import type {} from '../ui-slots';
import type { Context } from '@deepseek-ai/cordis';
import Entry from './NavigationEntry.vue';
export const name = 'mono.recent-added-ui';
export const inject = ['mono.pages', 'mono.slots', 'mono.workspace-view'];
export function apply(ctx: Context) {
  const page = withPluginContext(withWorkspacePage(ctx['mono.workspace-view'].component, useCollection, 'page.recent-added'), ctx);
  registerWorkspacePlayback(ctx, 'page.recent-added');
  ctx.effect(() => ctx['mono.pages'].register({
    key: 'page.recent-added',
    matches: ({ state }) => state.activeView === 'library' && !state.isLibraryPanelMode && !state.activePlaylistId && state.activeCollection === 'all' && state.activeLibraryFilter === 'recentAdded',
    resolve: (_context, params) => ({ key: 'page.recent-added', props: { ...params } }),
  }));

  ctx.effect(() => ctx['mono.slots'].whenDeclared('library.navigation-actions', target => target.register({ kind: 'list', id: name, order: 20, component: Entry, bindings: { onOpenRecentAdded: () => openPluginPage(ctx, { isLibraryPanelMode: true }, 'recentAdded') } })));
  ctx.effect(() => ctx['mono.slots'].whenDeclared('main.page', target => target.register({
    kind: 'keyed', key: 'page.recent-added', component: page, bindings: { workspacePageKey: 'page.recent-added' },
  })));
  ctx.effect(() => ctx['mono.slots'].whenDeclared('library.content', target => target.register({
    kind: 'keyed', key: 'page.recent-added', component: page, bindings: { workspacePageKey: 'page.recent-added' },
  })));
}
