import { withPluginContext } from '../remote-client/vue';
import DownloadQueueNext from './DownloadQueueNext.vue';
import TransportAction from './TransportAction.vue';
import type { Context } from '@deepseek-ai/cordis';
import type {} from '../ui-slots';
import type {} from './index';
import QualityAction from './QualityAction.vue';
export function registerPlaybackActions(ctx: Context) {
  ctx.effect(() => ctx['mono.slots'].whenDeclared('downloads.menu.actions', target => target.register({kind:'list',id:'mono.playback.next',order:40,component:withPluginContext(DownloadQueueNext,ctx)})));
  for (const [slot, action, order] of [['player.transport-before', 'previous', 10], ['player.transport-after', 'next', 10], ['player.transport-after', 'mode', 20]] as const) {
    ctx.effect(() => ctx['mono.slots'].whenDeclared(slot, target => target.register({
      kind: 'list', id: 'mono.playback.' + action, order, component: TransportAction, bindings: { playback: ctx['mono.playback'], action },
    })));
  }
  ctx.effect(() => ctx['mono.slots'].whenDeclared('player.actions', target => target.register({
    kind: 'list', id: 'mono.playback.quality', order: 30, component: QualityAction, bindings: { playback: ctx['mono.playback'] },
  })));
}
