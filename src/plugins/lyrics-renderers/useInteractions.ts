import { computed, ref, watch, type Ref } from 'vue';
import type { LyricsRendererContext } from './types/lyricsRenderer';
import { useLyricsHighlight } from './composables/useLyricsHighlight';
import { useLyricsScroll } from './composables/useLyricsScroll';
import { usePlaybackTrack } from '../playback/useTrack';
import { usePlaybackSeek } from '../playback/useSeek';
import { usePlayerStore } from '../../stores/player';
import { usePluginService } from '../remote-client/useService';
import { useLyricsPageActions } from '../lyrics-page-ui/useActions';
import type {} from '../lyrics-search';

export function useRendererInteractions(
  getContext: () => LyricsRendererContext,
  stage: Ref<{ lyricsAnchorOffset?: () => number | null } | null>,
) {
  const player = usePlayerStore();
  const { activeTrack } = usePlaybackTrack();
  const seek = usePlaybackSeek(() => activeTrack.value);
  const search = usePluginService('mono.lyrics-search');
  const actions = useLyricsPageActions();
  const lines = computed(() => getContext().lines);
  const offset = computed(() => getContext().lyricTimeOffset);
  const size = computed(() => getContext().fontSize);
  const loading = computed(() => getContext().isLoading);
  const { activeLyricIndex, lyricWordProgress } = useLyricsHighlight({
    enabled: computed(() => getContext().isOpen),
    currentTime: computed(() => getContext().currentTime),
    isPlaying: computed(() => getContext().isPlaying),
    lines,
    lyricTimeOffset: offset,
  });
  const scroll = useLyricsScroll({
    activeLyricIndex,
    isLoadingLyrics: loading,
    lines,
    lyricFontSize: size,
    lyricTimeOffset: offset,
    getAnchorOffset: () => stage.value?.lyricsAnchorOffset?.() ?? null,
    onSeek: time => {
      void seek(time).catch(error => player.getPlaybackService()?.reportError(error));
    },
  });
  watch(() => getContext().isOpen, open => {
    if (open) void scroll.syncLyricsToCurrentTime();
  }, { flush: 'post' });
  watch(offset, () => { void scroll.scrollToActiveLyric(); });
  const failedCover = ref<string | null>(null);
  const coverUrl = computed(() => getContext().coverUrl === failedCover.value ? '' : getContext().coverUrl ?? '');
  return {
    ...scroll,
    activeLyricIndex,
    lyricWordProgress,
    coverUrl,
    handleCoverError: () => { failedCover.value = getContext().coverUrl; },
    openSearch: () => search.value?.search.open(),
    shiftTiming: actions.shiftLyricTiming,
  };
}
