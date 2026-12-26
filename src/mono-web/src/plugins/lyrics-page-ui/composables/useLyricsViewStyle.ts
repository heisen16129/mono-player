import type { MaybeRefOrGetter } from 'vue';
import { computed, toValue } from 'vue';
import type { LyricsPalette } from '../../lyrics-renderers/currentAppearance';

interface LyricsViewStyleOptions {
  palette: () => LyricsPalette;
  backgroundCoverUrl: MaybeRefOrGetter<string>;
  lyricFontSize: MaybeRefOrGetter<number>;
}

export function useLyricsViewStyle(options: LyricsViewStyleOptions) {
  const lyricsViewStyle = computed(() => {
    const { base, highlight, glow } = options.palette();
    return {
      '--lyrics-font-size': `${toValue(options.lyricFontSize)}px`,
      '--smw-lyrics-current': highlight,
      '--lyrics-base-color': base,
      '--lyrics-highlight-color': highlight,
      '--lyrics-glow-color': glow,
      '--lyrics-cover-bg': toValue(options.backgroundCoverUrl) ? `url("${toValue(options.backgroundCoverUrl)}")` : undefined,
    };
  });

  return {
    lyricsViewStyle,
  };
}
