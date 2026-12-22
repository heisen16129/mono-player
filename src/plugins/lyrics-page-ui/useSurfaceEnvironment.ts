import { readSetting } from '../../plugin-host/ui/featureSettings';
import { followsHomeLyricsBackground } from '../lyrics-renderers/composables/useLyricsAppearance';
import { computed, watch } from 'vue';
import type { LyricsPresentation } from '../../../packages/plugin-contracts/src/lyrics-presentation';
import { wallpaperEngineRuntime } from './composables/useWallpaperEngineBackground';
import { useLyricsWindowTransparency } from './composables/useLyricsWindowTransparency';

export function useSurfaceEnvironment(getPresentation: () => LyricsPresentation, isFullyOpen: () => boolean) {

  const transparent = computed(() => {
    const background = readSetting('lyricsBackground');
    return isFullyOpen() && !followsHomeLyricsBackground.value && (background.windowOpacity < 1 || (background.source === 'color' && background.opacity < 1));
  });
  useLyricsWindowTransparency(() => transparent.value);
  watch([getPresentation, transparent], ([service, enabled], _previous, cleanup) => {
    service.setDesktopTransparency(enabled);
    cleanup(() => service.setDesktopTransparency(false));
  }, { immediate: true, flush: 'sync' });
  return computed(() => {
    const background = readSetting('lyricsBackground');
    const scene = background.source === 'wallpaper' && background.wallpaperProjectType === 'scene' && Boolean(background.wallpaperProjectId);
    return followsHomeLyricsBackground.value || !scene || wallpaperEngineRuntime.value.phase === 'active' || wallpaperEngineRuntime.value.phase === 'error';
  });
}
