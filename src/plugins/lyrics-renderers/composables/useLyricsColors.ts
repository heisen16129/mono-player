import { useLyricsAppearance } from './useLyricsAppearance';
import { computed } from 'vue';
import { usePlayerStore } from '../../../stores/player';
import { useArtworkResource } from '../../../composables/useArtworkResource';
import { useArtworkDominantColor } from '../../../composables/useArtworkDominantColor';

export function useLyricsColors(perStyle = false) {
  const player = usePlayerStore();
  const appearance = perStyle ? useLyricsAppearance() : undefined;
  const useCover = computed(() => appearance?.settings.value.useThemeLyricColor ?? player.settings.useThemeLyricColor);
  const resource = useArtworkResource(() => player.currentTrack?.associatedArtwork || player.currentTrack?.artwork, () => player.currentTrack?.coverVersion, () => player.currentTrack?.id, () => useCover.value);
  const cover = useArtworkDominantColor(resource.url, () => useCover.value);
  const base = computed(() => useCover.value
    ? cover.value || '#a9b8c8' : (appearance?.settings.value.lyricFontColor ?? player.settings.lyricFontColor));
  const highlight = computed(() => (appearance?.settings.value.lyricHighlightColor ?? player.settings.lyricHighlightColor) || base.value);
  const glow = computed(() => (appearance?.settings.value.lyricGlowColor ?? player.settings.lyricGlowColor) || highlight.value);
  return { base, highlight, glow, useCover };
}
