import type { MaybeRefOrGetter, Ref } from 'vue';
import { computed, toValue } from 'vue';
import { t } from '../../ui-language/i18n';
import type { Locale } from '../../ui-language/types/locale';
import type { LyricLine, Track, TrackLyrics } from '../../../types/music';
import { trackArtworkSource } from '../../track-cover/utils/source';
import { normalizeTrackLyrics } from '../../lyrics-parser/utils/trackLyrics';

type LyricsStatus = 'idle' | 'loading' | 'ready' | 'empty' | 'error';

interface LyricsMetadataStateOptions {
  activeTrack: MaybeRefOrGetter<Track | null>;
  isLoadingLyrics: Ref<boolean>;
  lines: Ref<LyricLine[]>;
  locale: MaybeRefOrGetter<Locale>;
  lyricsError: MaybeRefOrGetter<string | null | undefined>;
  lyricsMetadata: MaybeRefOrGetter<TrackLyrics | null | undefined>;
  lyricsStatus: MaybeRefOrGetter<LyricsStatus | undefined>;
}

export function useLyricsMetadataState(options: LyricsMetadataStateOptions) {
  const activeLyrics = computed(() => toValue(options.lyricsMetadata) ?? normalizeTrackLyrics(toValue(options.activeTrack)));
  const isLyricsPending = computed(() => {
    const status = toValue(options.lyricsStatus);
    const awaitingResult = Boolean(toValue(options.activeTrack)) && (status == null || status === 'idle' || status === 'loading');
    return status === 'loading' || (!options.lines.value.length && (awaitingResult || options.isLoadingLyrics.value));
  });
  const emptyLyricsMessage = computed(() => {
    return toValue(options.lyricsStatus) === 'error'
      ? toValue(options.lyricsError) || '歌词加载失败'
      : t(toValue(options.locale), 'noLyrics');
  });
  const hasAssociatedLyrics = computed(() => Boolean(toValue(options.activeTrack)?.associatedLyrics?.lyrics.length));
  const activeArtwork = computed(() => {
    const track = toValue(options.activeTrack);
    return track?.associatedArtwork ?? trackArtworkSource(track);
  });
  const availableLyricFormats = computed(() => {
    const formats = activeLyrics.value?.lyrics.map((variant) => variant.format) ?? [];
    return formats.filter((format, index) => format && formats.indexOf(format) === index);
  });
  const downloadableLyricFormats = computed(() => {
    if (!hasAssociatedLyrics.value) return [];
    const formats = availableLyricFormats.value.length > 0
      ? availableLyricFormats.value
      : (activeLyrics.value?.lyrics[0] ? [activeLyrics.value.lyrics[0].format] : []);
    const items = formats.filter((format, index) => format && formats.indexOf(format) === index);
    if (items.includes('lrc') && !items.includes('txt')) {
      items.push('txt');
    }
    return items;
  });

  return {
    activeArtwork,
    activeLyrics,
    availableLyricFormats,
    downloadableLyricFormats,
    emptyLyricsMessage,
    hasAssociatedLyrics,
    isLyricsPending,
  };
}
