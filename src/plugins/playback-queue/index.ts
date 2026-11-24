import { withTrackCover } from '../track-cover/vue';
import type { Context } from '@deepseek-ai/cordis';
import type {} from '../ui-slots';
import type { PlaybackQueueService } from '../../../packages/plugin-contracts/src/playback-queue';
import { createPlaybackQueueService } from './model';
import { createQueueElements, type QueueElements } from './elements';
import { reportQueueError } from './platform';
import Action from './Action.vue';
import Overlay from './Overlay.vue';

export const name = 'mono.playback-queue';
export const inject = ['mono.track-cover', 'mono.slots'];
export function apply(ctx: Context) {
  const OverlayWithTrackCover = withTrackCover(Overlay, ctx);

  let elements: QueueElements;
  const service = createPlaybackQueueService(() => elements.locate(), reportQueueError);
  elements = createQueueElements(service);
  ctx.provide('mono.playback-queue', service);
  ctx.effect(() => () => { elements.dispose(); service.dispose(); });
  const bindings = { service, elements };
  ctx.effect(() => ctx['mono.slots'].whenDeclared('player.trailing-actions', target => target.register({ kind: 'list', id: name, order: 100, component: Action, bindings })));
  ctx.effect(() => ctx['mono.slots'].whenDeclared('shell.overlay', target => target.register({ kind: 'list', id: name, order: 25, component: OverlayWithTrackCover, bindings })));
}
declare module '@deepseek-ai/cordis/lib/types/context' { interface Context { 'mono.playback-queue': PlaybackQueueService } }
