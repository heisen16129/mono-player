import { computed, onScopeDispose, shallowRef } from 'vue';
import { defaultPlaybackLyricsPalette } from '../../lyrics-renderers/currentAppearance';
import { subscribeToLyricsPalette } from '../../lyrics-renderers/playbackPaletteChannel';

export function useDesktopLyricsColors() {
  const palette = shallowRef(defaultPlaybackLyricsPalette);
  if (typeof BroadcastChannel !== 'undefined') {
    onScopeDispose(subscribeToLyricsPalette(colors => { palette.value = colors; }));
  }
  return {
    lyricBaseColor: computed(() => palette.value.base),
    lyricColor: computed(() => palette.value.highlight),
    lyricGlowColor: computed(() => palette.value.glow),
  };
}
