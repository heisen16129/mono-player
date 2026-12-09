import { withPluginContext } from '../remote-client/vue';
import DownloadQueueNext from './DownloadQueueNext.vue';
import type { Context } from '@deepseek-ai/cordis';
import type {} from '../ui-slots';
import type {} from './index';
import { createPanelSnapshot } from '../ui-settings/panelSnapshot';
import PlaybackBehaviorCard from './behavior/Card.vue';
import type { PlaybackBehavior, PlaybackBehaviorRemote } from './behavior/types';
import QualityAction from './QualityAction.vue';
export function registerPlaybackActions(ctx: Context, remote: PlaybackBehaviorRemote, reportError: (error: unknown) => void) {
  const snapshot = createPanelSnapshot<PlaybackBehavior>(ctx, 'playback', {
    id: 'mono.playback.behavior',
    load: () => remote.readBehavior({}),
    async subscribe(change, disconnected) {
      const sub = await remote.$subscribe('behaviorChanged', value => change(value as PlaybackBehavior));
      void sub.done.catch(disconnected);
      return () => sub.close();
    },
  });
  ctx.effect(() => ctx['mono.slots'].whenDeclared('settings.playback.extensions', slot => slot.register({
    kind: 'list', id: 'mono.playback.behavior', order: 0, component: PlaybackBehaviorCard, bindings: { remote, reportError, snapshot },
  })));
  ctx.effect(() => ctx['mono.slots'].whenDeclared('downloads.menu.actions', target => target.register({kind:'list',id:'mono.playback.next',order:40,component:withPluginContext(DownloadQueueNext,ctx)})));
  ctx.effect(() => ctx['mono.slots'].whenDeclared('player.actions', target => target.register({
    kind: 'list', id: 'mono.playback.quality', order: 30, component: QualityAction, bindings: { playback: ctx['mono.playback'] },
  })));
}
