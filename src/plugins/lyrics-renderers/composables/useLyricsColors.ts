import { readSetting } from '../../../plugin-host/ui/featureSettings';
import { useLyricsAppearance } from './useLyricsAppearance';
import { computed } from 'vue';
import { usePlayerStore } from '../../../stores/player';
import { useArtworkResource } from '../../../composables/useArtworkResource';
import { useArtworkDominantColor } from '../../../composables/useArtworkDominantColor';
import { resolveLyricsPalette } from '../currentAppearance';

export function useLyricsColors(perStyle = false) {
  const player = usePlayerStore();
  const appearance = perStyle ? useLyricsAppearance() : undefined;
  const useCover = computed(() => appearance?.settings.value.useThemeLyricColor ?? readSetting('useThemeLyricColor'));
  const resource = useArtworkResource(() => player.currentTrack?.associatedArtwork || player.currentTrack?.artwork, () => player.currentTrack?.coverVersion, () => player.currentTrack?.id, () => useCover.value);
  const cover = useArtworkDominantColor(resource.url, () => useCover.value);
  const palette = computed(() => resolveLyricsPalette({
    useThemeLyricColor: useCover.value,
    lyricFontColor: appearance?.settings.value.lyricFontColor ?? readSetting('lyricFontColor'),
    lyricHighlightColor: appearance?.settings.value.lyricHighlightColor ?? readSetting('lyricHighlightColor'),
    lyricGlowColor: appearance?.settings.value.lyricGlowColor ?? readSetting('lyricGlowColor'),
  }, cover.value));
  return { base: computed(() => palette.value.base), highlight: computed(() => palette.value.highlight), glow: computed(() => palette.value.glow), useCover };
}
