import { registerPluginStyles } from '../../plugin-host/ui/styles';
import pluginStyle0 from './styles/theme-layout.css?inline';
import { openPluginPage } from '../navigation/open';
import type {} from '../search-input';
import type {} from '../library-content-layout';
import { withDefaultCover } from '../default-cover/vue';
import { withPluginContext } from '../remote-client/vue';
import type {} from '../track-table';
import { withArtwork } from '../../composables/useArtworkResource';
import type { Context } from '@deepseek-ai/cordis';
import LibraryHeaderAction from './LibraryHeaderAction.vue';
import type {} from '../ui-slots';
import View from './AppArtistsPageOutlet.vue';

export const name = 'mono.artists-ui';
export const inject = ['mono.navigation', 'mono.pages', 'mono.search-input', 'mono.library-content-layout', 'mono.default-cover', 'mono.track-table', 'mono.slots'];
export function apply(ctx: Context) {
  ctx.provide('mono.artists-ui', { open(name: string) {
    const navigation = ctx['mono.navigation'];
    const panelMode = navigation.getSnapshot().isLibraryPanelMode;
    navigation.openArtistsView(name);
    navigation.update({ isLibraryPanelMode: panelMode });
  } });
  registerPluginStyles(ctx, [{ css: pluginStyle0, order: 10 }]);
  ctx.effect(() => ctx['mono.pages'].register({
    key: 'page.artists',
    matches: ({ state }) => state.activeView === 'artists',
    resolve: (_context, params) => ({ key: 'page.artists', props: { ...params } }),
  }));

  const ViewWithDefaultCover = withDefaultCover(View, ctx);

  ctx.effect(() => ctx['mono.slots'].whenDeclared('library.header-actions', target => target.register({ kind: 'list', id: name, order: 20, component: LibraryHeaderAction, bindings: { onOpenArtists: () => openPluginPage(ctx, { activeView: 'artists' }, 'all') } })));
  ctx.effect(() => ctx['mono.slots'].whenDeclared('main.page', target => target.register({
    kind: 'keyed', key: 'page.artists', component: withPluginContext(withArtwork(ViewWithDefaultCover, ctx), ctx),
    children: { 'artists.navigation': { kind: 'single' } },
  })));
}

declare module '@deepseek-ai/cordis/lib/types/context' {
  interface Context { 'mono.artists-ui': { open(name: string): void } }
}
