import monoClientPackage from './package.json';
import { clientInject } from '../../../packages/plugin-contracts/src/client-dependencies.mjs';
import { withPluginContext } from '../remote-client/vue';
import { registerCoverUpdates } from './updates';
import type { TrackUpdate } from '../../types/trackUpdate';
import DockCover from './DockCover.vue';
import { registerCoverSlots } from './slots';
import type { Context } from '@deepseek-ai/cordis';
import { withArtwork } from '../../composables/useArtworkResource';
import { withDefaultCover } from '../default-cover/vue';
import TrackCoverThumb from './components/TrackCoverThumb.vue';
export const name = 'mono.track-cover';
export const inject = clientInject(monoClientPackage);
export function apply(ctx: Context) {
  const subscribeUpdates = registerCoverUpdates(ctx);
  const component = withArtwork(withDefaultCover(TrackCoverThumb, ctx), ctx) as typeof TrackCoverThumb;
  ctx.provide(name, { component, subscribeUpdates });
  ctx.inject(['mono.slots'], child => {
    child.effect(() => child['mono.slots'].whenDeclared('player.cover', slot => slot.register({
      kind: 'single', component: withPluginContext(withArtwork(withDefaultCover(DockCover, ctx), ctx), ctx),
    })));
  });
  ctx.inject(['mono.slots', 'mono.track-table'], child => registerCoverSlots(child, component));
}
declare module '@deepseek-ai/cordis/lib/types/context' {
  interface Context { 'mono.track-cover': { subscribeUpdates(listener: (update: TrackUpdate) => void): () => void; component: typeof TrackCoverThumb } }
}
