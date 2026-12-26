import { readSetting } from '../../../plugin-host/ui/featureSettings';
import { useLyricsAppearance } from './useLyricsAppearance';
import { computed } from 'vue';
import { usePlayerStore } from '../../../stores/player';
import { useArtworkResource } from '../../../composables/useArtworkResource';
import { useArtworkDominantColor } from '../../../composables/useArtworkDominantColor';
import { lyricsPaletteUsesCover, resolveLyricsPalette } from '../currentAppearance';

export function useLyricsColors(perStyle = false, options: { enabled?: () => boolean; coverOverride?: () => string | undefined } = {}) {
  const player = usePlayerStore();
  const appearance = perStyle ? useLyricsAppearance() : undefined;
  const useCover = computed(() => appearance?.settings.value.useThemeLyricColor ?? readSetting('useThemeLyricColor'));
  const colors = computed(() => ({
    useThemeLyricColor: useCover.value,
    lyricFontColor: appearance?.settings.value.lyricFontColor ?? readSetting('lyricFontColor'),
    lyricHighlightColor: appearance?.settings.value.lyricHighlightColor ?? readSetting('lyricHighlightColor'),
    lyricGlowColor: appearance?.settings.value.lyricGlowColor ?? readSetting('lyricGlowColor'),
  }));
  const needsCover = () => (options.enabled?.() ?? true) && lyricsPaletteUsesCover(colors.value);
  const resource = useArtworkResource(() => player.currentTrack?.associatedArtwork || player.currentTrack?.artwork, () => player.currentTrack?.coverVersion, () => player.currentTrack?.id, () => needsCover() && options.coverOverride?.() === undefined);
  const cover = useArtworkDominantColor(() => options.coverOverride?.() ?? resource.url.value, needsCover);
  const palette = computed(() => resolveLyricsPalette(colors.value, cover.value));
  return {
    base: computed(() => palette.value.base),
    highlight: computed(() => palette.value.highlight),
    glow: computed(() => palette.value.glow),
    useCover,
    highlightSource: computed(() => colors.value.lyricHighlightColor),
    glowSource: computed(() => colors.value.lyricGlowColor),
  };
}
