import { withPluginContext } from '../remote-client/vue';
import { registerWorkspacePlayback } from '../playback/workspace';
import { withWorkspacePage } from '../workspace-view/page';
import { useCollection } from './useCollection';
import { openPluginPage } from '../navigation/open';
import type {} from '../workspace-view';
import type {} from '../ui-slots';
import type { Context } from '@deepseek-ai/cordis';
import Entry from './NavigationEntry.vue';
export const name = 'mono.all-songs-ui';
export const inject = ['mono.pages', 'mono.slots', 'mono.workspace-view'];
export function apply(ctx: Context) {
  const page = withPluginContext(withWorkspacePage(ctx['mono.workspace-view'].component, useCollection, 'page.all-songs'), ctx);
  registerWorkspacePlayback(ctx, 'page.all-songs');
  ctx.effect(() => ctx['mono.pages'].register({
    key: 'page.all-songs',
    matches: ({ state }) => state.activeView === 'library' && !state.isLibraryPanelMode && !state.activePlaylistId && state.activeCollection === 'all' && state.activeLibraryFilter === 'all',
    resolve: (_context, params) => ({ key: 'page.all-songs', props: { ...params } }),
  }));

  ctx.effect(() => ctx['mono.slots'].whenDeclared('library.navigation-actions', target => target.register({ kind: 'list', id: name, order: 10, component: Entry, bindings: { onOpenAll: () => openPluginPage(ctx, { isLibraryPanelMode: true }, 'all') } })));
  ctx.effect(() => ctx['mono.slots'].whenDeclared('main.page', target => target.register({
    kind: 'keyed', key: 'page.all-songs', component: page, bindings: { workspacePageKey: 'page.all-songs' },
  })));
  ctx.effect(() => ctx['mono.pages'].register({ key: 'page.folder',
    resolve: (_context, props) => ({ key: 'page.folder', props }),
  }));
  for (const key of ['page.all-songs', 'page.folder']) {
    ctx.effect(() => ctx['mono.slots'].whenDeclared('library.content', target => target.register({
      kind: 'keyed', key, component: page, bindings: { workspacePageKey: 'page.all-songs' },
    })));
  }
}
