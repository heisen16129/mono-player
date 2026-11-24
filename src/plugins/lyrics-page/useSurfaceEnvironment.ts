import { computed, watch } from 'vue';
import type { LyricsPresentation } from '../../../packages/plugin-contracts/src/lyrics-presentation';
import { usePlayerStore } from '../../stores/player';
import { wallpaperEngineRuntime } from '../../composables/useWallpaperEngineBackground';
import { useLyricsWindowTransparency } from '../../composables/useLyricsWindowTransparency';

export function useSurfaceEnvironment(getPresentation: () => LyricsPresentation, isOpen: () => boolean) {
  const player = usePlayerStore();
  const transparent = computed(() => {
    const background = player.settings.lyricsBackground;
    return isOpen() && (background.windowOpacity < 1 || (background.source === 'color' && background.opacity < 1));
  });
  useLyricsWindowTransparency(() => transparent.value);
  watch([getPresentation, transparent], ([service, enabled], _previous, cleanup) => {
    service.setDesktopTransparency(enabled);
    cleanup(() => service.setDesktopTransparency(false));
  }, { immediate: true, flush: 'sync' });
  return computed(() => {
    const background = player.settings.lyricsBackground;
    const scene = background.source === 'wallpaper' && background.wallpaperProjectType === 'scene' && Boolean(background.wallpaperProjectId);
    return !scene || wallpaperEngineRuntime.value.phase === 'active' || wallpaperEngineRuntime.value.phase === 'error';
  });
}
