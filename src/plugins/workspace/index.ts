import type {} from '../search-input';
import type {} from '../folder-cover';
import { withEmptyState } from '../empty-state/vue';
import { withDefaultCover } from '../default-cover/vue';
import { withPluginContext } from '../remote-client/vue';
import type {} from '../track-table';
import { withArtwork } from '../../composables/useArtworkResource';
import type { Context } from '@deepseek-ai/cordis';
import type {} from '../ui-slots';
import View from './AppWorkspacePageOutlet.vue';
import WorkspaceView from './WorkspaceView.vue';

export const name = 'mono.workspace';
export const inject = ['mono.search-input', 'mono.folder-cover', 'mono.empty-state', 'mono.default-cover', 'mono.track-table', 'mono.slots'];
export function apply(ctx: Context) {
  const ViewWithDefaultCover = withEmptyState(withDefaultCover(View, ctx), ctx);
  const WorkspaceViewWithDefaultCover = withEmptyState(withDefaultCover(WorkspaceView, ctx), ctx);

  ctx.effect(() => ctx['mono.slots'].whenDeclared('library.content', target => target.register({ kind: 'single', component: withPluginContext(withArtwork(WorkspaceViewWithDefaultCover, ctx), ctx) })));
  ctx.effect(() => ctx['mono.slots'].whenDeclared('main.page', target => target.register({
    kind: 'keyed', key: 'page.workspace', component: withPluginContext(withArtwork(ViewWithDefaultCover, ctx), ctx),
  })));
}
