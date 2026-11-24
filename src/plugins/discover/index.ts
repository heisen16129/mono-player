import { withSpinnerIcon } from '../spinner-icon/vue';
import type {} from './online-search/index';
import { withEmptyState } from '../empty-state/vue';
import { withDefaultCover } from '../default-cover/vue';
import type {} from '../track-table';
import type {} from '../../../packages/plugin-contracts/src/settings-remote';
import type { RemoteContext } from '../remote-client/service';
import { withPluginContext } from '../remote-client/vue';
import { withArtwork } from '../../composables/useArtworkResource';
import type { Context } from '@deepseek-ai/cordis';
import View from './AppDiscoverPageOutlet.vue';
import NavigationEntry from './NavigationEntry.vue';
import type {} from '../ui-slots';
import { createDiscoverSearchService } from './searchModel';
import type { PluginSearchTrack } from '../../types/plugin';
import type { AppDiscoverSearchService } from '../../types/onlineSearch';

export const name = 'mono.discover';
export const inject = ['mono.spinner-icon', 'mono.online-search', 'mono.empty-state', 'mono.default-cover', 'mono.track-table', 'mono.slots', 'mono.remote-client'];
export async function apply(ctx: Context) {
  const ViewWithDefaultCover = withSpinnerIcon(withEmptyState(withDefaultCover(View, ctx), ctx), ctx);
  const NavigationEntryWithDefaultCover = withDefaultCover(NavigationEntry, ctx);

  await (ctx as RemoteContext).remote.$mount({ namespace: 'mono.search-history-access', methods: ["updateSearchHistory"] });
  const search = createDiscoverSearchService<PluginSearchTrack>();
  ctx.provide('mono.discover.search', search);
  ctx.effect(() => () => search.dispose());
  ctx.effect(() => ctx['mono.slots'].whenDeclared('mono.navigation-menu', target =>
    target.register({ kind: 'list', id: name, order: 0, component: NavigationEntryWithDefaultCover })));
  ctx.effect(() => ctx['mono.slots'].whenDeclared('main.page', target => target.register({
    kind: 'keyed', key: 'page.discover', component: withPluginContext(withArtwork(ViewWithDefaultCover, ctx), ctx), bindings: { search },
  })));
}

declare module '@deepseek-ai/cordis/lib/types/context' {
  interface Context { 'mono.discover.search': AppDiscoverSearchService }
}
