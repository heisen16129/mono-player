import monoClientPackage from './package.json';
import { clientInject } from '../../../packages/plugin-contracts/src/client-dependencies.mjs';
import { registerQueueState } from './state';
import type {} from '../playback';
import { beginPreparingPlayback } from '../playback/preparing';
import { usePlayerStore } from '../../stores/player';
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
import PlaybackModeAction from './PlaybackModeAction.vue';
import TransportAction from './TransportAction.vue';
import { navigateQueue } from './queueNavigation';
import { createPlaybackMode } from './mode';
import type { RemoteContext } from '../remote-client/service';

export const name = 'mono.playback-queue';
export const inject = clientInject(monoClientPackage);
export async function apply(ctx: Context) {
  const playback = ctx['mono.playback'];
  const remote = await (ctx as RemoteContext).remote.$mount({
    namespace: 'mono.playback-queue-host-service', methods: ['play', 'setPlaybackMode', 'next', 'previous'],
  });
  const mode = createPlaybackMode({
    on: playback.on,
    readQueue: playback.readQueue,
    setPlaybackMode: async playbackMode => { await remote.setPlaybackMode({ playbackMode }); },
  }, playback.receiveQueueSnapshot);
  ctx.effect(() => () => mode.dispose());
  await mode.initialize();
  ctx.effect(() => ctx['mono.slots'].whenDeclared('track.menu.actions', target => target.register({
    kind: 'list', id: name + '.next', order: 10, component: withPluginContext(QueueMenuAction, ctx), bindings: { position: 'next' },
  })));
  ctx.effect(() => ctx['mono.slots'].whenDeclared('track.menu.actions', target => target.register({
    kind: 'list', id: name, order: 50, component: withPluginContext(QueueMenuAction, ctx), bindings: { position: 'last' },
  })));

  let active = true;
  ctx.effect(() => () => { active = false; });
  let elements: QueueElements;
  const switchTrack = async (action: 'next' | 'previous') => {
    if (!active) return;
    const queue = playback.current.getSnapshot().queue;
    await navigateQueue(queue, action === 'next' ? 1 : -1, usePlayerStore().findLibraryTrack, async () => {
      await remote[action]({}, { timeoutMs: 30000 });
    });
  };
  const service = createPlaybackQueueService(() => elements.locate(), reportQueueError, async track => {
    if (!active) return;
    const finishPreparing = beginPreparingPlayback(track);
    try {
      await remote.play({ track }, { timeoutMs: 30000 });
    } finally {
      finishPreparing();
    }
  }, mode.controller, switchTrack);
  elements = createQueueElements(service);
  ctx.provide('mono.playback-queue', service);
  for (const [slot, action] of [['player.transport-before', 'previous'], ['player.transport-after', 'next']] as const) {
    ctx.effect(() => ctx['mono.slots'].whenDeclared(slot, target => target.register({
      kind: 'list', id: name + '.transport.' + action, order: 10, component: TransportAction,
      bindings: { service, action },
    })));
  }
  ctx.effect(() => ctx['mono.slots'].whenDeclared('player.transport-after', target => target.register({
    kind: 'list', id: name + '.mode', order: 20, component: PlaybackModeAction,
    bindings: { service },
  })));
  registerQueueState(ctx, service.updateContext);
  ctx.effect(() => () => { elements.dispose(); service.dispose(); });
  const bindings = { service, elements };
  ctx.effect(() => ctx['mono.slots'].whenDeclared('player.secondary-actions', target => target.register({ kind: 'list', id: name, order: 100, component: Action, bindings })));
  ctx.effect(() => ctx['mono.slots'].whenDeclared('shell.overlay', target => target.register({ kind: 'list', id: name, order: 25, component: Overlay, children: { 'playback-queue.row.cover': { kind: 'list' } }, bindings })));
}
declare module '@deepseek-ai/cordis/lib/types/context' { interface Context { 'mono.playback-queue': PlaybackQueueService } }
