import type {} from '../base-context-menu';
import { withEmptyState } from '../empty-state/vue';
import { withDefaultCover } from '../default-cover/vue';
import { withPluginContext } from '../remote-client/vue';
import type {} from '../track-table';
import { withArtwork } from '../../composables/useArtworkResource';
import type { Context } from '@deepseek-ai/cordis';
import type {} from '../ui-slots';
import View from './AppDownloadsPageOutlet.vue';

export const name = 'mono.downloads';
export const inject = ['mono.base-context-menu', 'mono.empty-state', 'mono.default-cover', 'mono.track-table', 'mono.slots'];
export function apply(ctx: Context) {
  const ViewWithDefaultCover = withEmptyState(withDefaultCover(View, ctx), ctx);

  ctx.effect(() => ctx['mono.slots'].whenDeclared('main.page', target => target.register({
    kind: 'keyed', key: 'page.downloads', component: withPluginContext(withArtwork(ViewWithDefaultCover, ctx), ctx),
  })));
}
