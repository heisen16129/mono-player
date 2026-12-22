import { registerStyleShortcuts } from './services/styleShortcuts';
import PlaybackSync from './PlaybackSync.vue';
import type {} from '../playback';
import PlayerAction from './PlayerAction.vue';
import type {} from '../../../packages/plugin-contracts/src/settings-remote';
import type { RemoteContext } from '../remote-client/service';
import { withPluginContext } from '../remote-client/vue';
import type { Context } from '@deepseek-ai/cordis';
import type {} from '../ui-slots';
import { createPanelSnapshot } from '../ui-settings/panelSnapshot';
import { loadDesktopAppearance, type DesktopAppearance } from './services/desktopLyricsAppearance';
import DesktopLyricsSetting from './DesktopLyricsSetting.vue';
import { createDesktopStyles, withDesktopStyles } from './styles';
import { createCardLyricsPlugin } from './card';

export async function registerDesktopLyricsSettings(ctx: Context) {
  const slots = ctx.get('mono.slots');
  if (!slots) return;
  const consumer = ctx.get('mono.application.context') as RemoteContext;
  const visible = createPanelSnapshot(ctx, 'lyrics', {
    id: 'mono.desktop-lyrics.visibility',
    load: () => ctx.get('mono.playback')?.isDesktopWindowVisible() ?? Promise.resolve(false),
    async subscribe(change) {
      const playback = ctx.get('mono.playback');
      const stop = await playback?.on('desktopLyricsVisibilityChanged', value => change(value));
      return async () => { stop?.(); };
    },
  });
  const appearance = createPanelSnapshot<DesktopAppearance>(ctx, 'lyrics', {
    id: 'mono.desktop-lyrics',
    load: () => loadDesktopAppearance(consumer),
    async subscribe(change, disconnected) {
      const sub = await consumer.remote['mono.settings-host-service'].$subscribe('changed', event => {
        if ((event as { namespace: string }).namespace === 'mono.desktop-lyrics') change();
      });
      void sub.done.catch(disconnected);
      return () => sub.close();
    },
  });
  ctx.inject(['mono.playback'], playbackCtx => {
    playbackCtx.effect(() => slots.whenDeclared('shell.runtime', target => target.register({
      kind: 'list', id: 'mono.desktop-lyrics.sync', order: 11, component: PlaybackSync,
    })));
    playbackCtx.effect(() => slots.whenDeclared('player.actions', target => target.register({
      kind: 'list', id: 'mono.desktop-lyrics', order: 40, component: PlayerAction,
      bindings: { playback: playbackCtx['mono.playback'] },
    })));
  });
  const styles = createDesktopStyles();
  await ctx.plugin(createCardLyricsPlugin(styles));
  registerStyleShortcuts(ctx, consumer, styles);
  ctx.effect(() => slots.whenDeclared('settings.lyrics.extensions', target => target.register({
    kind: 'list', id: 'mono.desktop-lyrics', order: 10, component: withPluginContext(withDesktopStyles(DesktopLyricsSetting, styles), consumer), bindings: { snapshot: appearance, visible },
  })));
}
