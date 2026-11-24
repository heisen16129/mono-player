import { withTrackCover } from '../track-cover/vue';
import { withSpinnerIcon } from '../spinner-icon/vue';
import type { Context } from '@deepseek-ai/cordis';
import TrackTable from './components/TrackTable.vue';

export const name = 'mono.track-table';
export const inject = ['mono.track-cover', 'mono.spinner-icon'];
export function apply(ctx: Context) {
  ctx.provide(name, { component: withTrackCover(withSpinnerIcon(TrackTable, ctx, ['loadNextPage', 'scrollToTrack']), ctx, ['loadNextPage', 'scrollToTrack']) as typeof TrackTable });
}

declare module '@deepseek-ai/cordis/lib/types/context' {
  interface Context { 'mono.track-table': { component: typeof TrackTable } }
}
