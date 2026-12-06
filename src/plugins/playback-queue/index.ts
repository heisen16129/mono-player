import { registerQueueState } from './state';
import type {} from '../playback';
import { usePlayerStore } from '../../stores/player';
import { startTracks } from '../playback/startTracks';
import { isRemoteTrack } from '../playback/utils/playback';
import { withPluginContext } from '../remote-client/vue';
import QueueMenuAction from './QueueMenuAction.vue';
import type { Context } from '@deepseek-ai/cordis';
import type {} from '../ui-slots';
import type { PlaybackQueueService } from '../../../packages/plugin-contracts/src/playback-queue';
import { createPlaybackQueueService } from './model';
import { createQueueElements, type QueueElements } from './elements';
import { reportQueueError } from './platform';
import Action from './Action.vue';
import Overlay from './Overlay.vue';

export const name = 'mono.playback-queue';
export const inject = ['mono.slots', 'mono.playback'];
export function apply(ctx: Context) {
  ctx.effect(() => ctx['mono.slots'].whenDeclared('track.menu.actions', target => target.register({
    kind: 'list', id: name + '.next', order: 10, component: withPluginContext(QueueMenuAction, ctx), bindings: { position: 'next' },
  })));
  ctx.effect(() => ctx['mono.slots'].whenDeclared('track.menu.actions', target => target.register({
    kind: 'list', id: name, order: 50, component: withPluginContext(QueueMenuAction, ctx), bindings: { position: 'last' },
  })));

  let active = true;
  ctx.effect(() => () => { active = false; });
  let elements: QueueElements;
  const service = createPlaybackQueueService(() => elements.locate(), reportQueueError, async track => {
    const playback = ctx['mono.playback'];
    if (!isRemoteTrack(track)) {
      await playback.play({ track });
      return;
    }
    const queue = await playback.readQueue();
    const current = queue.tracks.find(item => item.id === track.id && item.path === track.path);
    if (active && current) await startTracks(usePlayerStore(), queue.tracks, current);
  });
  elements = createQueueElements(service);
  ctx.provide('mono.playback-queue', service);
  registerQueueState(ctx, service.updateContext);
  ctx.effect(() => () => { elements.dispose(); service.dispose(); });
  const bindings = { service, elements };
  ctx.effect(() => ctx['mono.slots'].whenDeclared('player.secondary-actions', target => target.register({ kind: 'list', id: name, order: 100, component: Action, bindings })));
  ctx.effect(() => ctx['mono.slots'].whenDeclared('shell.overlay', target => target.register({ kind: 'list', id: name, order: 25, component: Overlay, children: { 'playback-queue.row.cover': { kind: 'list' } }, bindings })));
}
declare module '@deepseek-ai/cordis/lib/types/context' { interface Context { 'mono.playback-queue': PlaybackQueueService } }
