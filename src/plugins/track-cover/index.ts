import type { Context } from '@deepseek-ai/cordis';
import { withArtwork } from '../../composables/useArtworkResource';
import { withDefaultCover } from '../default-cover/vue';
import TrackCoverThumb from './components/TrackCoverThumb.vue';
export const name = 'mono.track-cover';
export const inject = ['mono.default-cover', 'mono.remote-client'];
export function apply(ctx: Context) {
  ctx.provide(name, { component: withArtwork(withDefaultCover(TrackCoverThumb, ctx), ctx) as typeof TrackCoverThumb });
}
declare module '@deepseek-ai/cordis/lib/types/context' {
  interface Context { 'mono.track-cover': { component: typeof TrackCoverThumb } }
}
