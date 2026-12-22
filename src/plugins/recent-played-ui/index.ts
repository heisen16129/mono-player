import monoClientPackage from './package.json';
import { registerPageShortcut } from '../../plugin-host/ui/pageShortcut';
import { clientInject } from '../../../packages/plugin-contracts/src/client-dependencies.mjs';
import { withPluginContext } from '../remote-client/vue';
import { registerWorkspacePlayback } from '../playback/workspace';
import { withWorkspacePage } from '../workspace-view/page';
import { useCollection } from './useCollection';
import type {} from '../navigation';
import type {} from '../workspace-view';
import type {} from '../ui-slots';
import type { Context } from '@deepseek-ai/cordis';
import Entry from './NavigationEntry.vue';
export const name = 'mono.recent-played-ui';
export const inject = clientInject(monoClientPackage);
export function apply(ctx: Context) {
  const page = withPluginContext(withWorkspacePage(ctx['mono.workspace-view'].component, useCollection, 'page.recent-played'), ctx);
  registerWorkspacePlayback(ctx, 'page.recent-played');
  ctx.effect(() => ctx['mono.pages'].register({
    key: 'page.recent-played',
    libraryFilter: 'recentPlayed',
    matches: ({ state }) => state.activeView === 'library' && !state.isLibraryPanelMode && !state.activePlaylistId && state.activeCollection === 'all' && state.activeLibraryFilter === 'recentPlayed',
    resolve: (_context, params) => ({ key: 'page.recent-played', props: { ...params } }),
  }));

  const openPage = () => ctx['mono.navigation'].open('page.recent-played');
  ctx.provide('mono.recent-played-ui.page', { open: openPage });
  registerPageShortcut(ctx, monoClientPackage.mono.plugin, 'mono.recent-played-ui.page', 'open', 'Open Recently Played', openPage, 'recent-played');
  ctx.effect(() => ctx['mono.slots'].whenDeclared('library.navigation-actions', target => target.register({ kind: 'list', id: name, order: 30, component: Entry, bindings: { onOpenRecentPlayed: openPage } })));
  ctx.effect(() => ctx['mono.slots'].whenDeclared('main.page', target => target.register({
    kind: 'keyed', key: 'page.recent-played', component: page, bindings: { workspacePageKey: 'page.recent-played' },
  })));
  ctx.effect(() => ctx['mono.slots'].whenDeclared('library.content', target => target.register({
    kind: 'keyed', key: 'page.recent-played', component: page, bindings: { workspacePageKey: 'page.recent-played' },
  })));
}

declare module '@deepseek-ai/cordis/lib/types/context' {
  interface Context {
    'mono.recent-played-ui.page': { open(): void };
  }
}
