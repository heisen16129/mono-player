import PlaybackSync from './PlaybackSync.vue';
import { withArtwork } from '../../composables/useArtworkResource';
import type {} from '../playback';
import PlayerAction from './PlayerAction.vue';
import type {} from '../../../packages/plugin-contracts/src/settings-remote';
import type { RemoteContext } from '../remote-client/service';
import { withPluginContext } from '../remote-client/vue';
import type { Context } from '@deepseek-ai/cordis';
import type {} from '../ui-slots';
import DesktopLyricsSetting from './DesktopLyricsSetting.vue';
import { createDesktopStyles, withDesktopStyles } from './styles';
import { createCardLyricsPlugin } from './card';

export async function registerDesktopLyricsSettings(ctx: Context) {
  const slots = ctx.get('mono.slots');
  if (!slots) return;
  const consumer = ctx.get('mono.application.context') as RemoteContext;
  ctx.inject(['mono.playback'], playbackCtx => {
    playbackCtx.effect(() => slots.whenDeclared('shell.overlay', target => target.register({
      kind: 'list', id: 'mono.desktop-lyrics.sync', order: 11, component: withArtwork(PlaybackSync, consumer),
    })));
    playbackCtx.effect(() => slots.whenDeclared('player.actions', target => target.register({
      kind: 'list', id: 'mono.desktop-lyrics', order: 40, component: PlayerAction,
      bindings: { playback: playbackCtx['mono.playback'] },
    })));
  });
  const styles = createDesktopStyles();
  await ctx.plugin(createCardLyricsPlugin(styles));
  ctx.effect(() => slots.whenDeclared('settings.lyrics.extensions', target => target.register({
    kind: 'list', id: 'mono.desktop-lyrics', order: 10, component: withPluginContext(withDesktopStyles(DesktopLyricsSetting, styles), consumer),
  })));
}
