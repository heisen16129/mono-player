import { effectScope, shallowRef, watch } from 'vue';
import type { Context } from '@deepseek-ai/cordis';
import type {} from '../lyrics-page-ui';
import type { PlaybackBarPresentation } from '../../../packages/plugin-contracts/src/playback-bar';
import { usePlayerStore } from '../../stores/player';
import { activeLyricsRenderer } from '../lyrics-renderers/useSettings';

export function registerPlaybackBarState(ctx: Context, presentation: PlaybackBarPresentation) {
  const scope = effectScope(), lyricsOpen = shallowRef(false);
  ctx.effect(() => () => scope.stop());
  ctx.inject(['mono.lyrics-page-ui.presentation'], child => {
    child.effect(() => {
      const service = child['mono.lyrics-page-ui.presentation'];
      const sync = () => { lyricsOpen.value = service.getSnapshot().isLyricsOpen; };
      const stop = service.subscribe(sync); sync();
      return () => { stop(); lyricsOpen.value = false; };
    });
  });
  scope.run(() => {
    const player = usePlayerStore();
    watch(() => ({ lyricsOpen: lyricsOpen.value,
      displayMode: player.settings.lyricsDockMode, rendererOwnsSurface: Boolean(activeLyricsRenderer.value?.ownsSurface),
    }), context => { if (ctx.get('mono.playback-bar.presentation') === presentation) presentation.updateContext(context); }, { immediate: true, flush: 'sync' });
  });
}
