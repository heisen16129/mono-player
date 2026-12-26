import { computed, ref, type Ref } from 'vue';
import type { LyricLine, Track } from '../../../types/music';
import { useLyricsHighlight } from '../../lyrics-renderers/composables/useLyricsHighlight';

interface DesktopLyricsCurrentLineOptions {
  activeTrack: Ref<Track | null>;
  currentTime: Ref<number>;
  isLoading: Ref<boolean>;
  lyricLines: Ref<LyricLine[]>;
  isPlaying: Readonly<Ref<boolean>>;
  speed: Readonly<Ref<number>>;
  floating: Readonly<Ref<boolean>>;
}

export function useDesktopLyricsCurrentLine({
  activeTrack, currentTime, isLoading, lyricLines, isPlaying, speed, floating,
}: DesktopLyricsCurrentLineOptions) {
  const hasTimedWords = computed(() => lyricLines.value.some(line => line.words?.length));
  const { activeLyricIndex, lyricWordProgress } = useLyricsHighlight({
    enabled: computed(() => floating.value && isPlaying.value && hasTimedWords.value),
    currentTime, isPlaying, speed, lines: lyricLines, lyricTimeOffset: ref(0),
  });
  const currentLine = computed(() => lyricLines.value[activeLyricIndex.value]);
  const currentLyric = computed(() => currentLine.value?.text ?? (isLoading.value ? '' : activeTrack.value?.title ?? ''));
  const currentTitle = computed(() => activeTrack.value?.title?.trim() || '');
  const currentWords = computed(() => currentLine.value?.words);
  const wordProgress = computed(() => {
    const line = currentLine.value;
    return line?.words?.map((_, index) => lyricWordProgress(line, activeLyricIndex.value, index)) ?? [];
  });
  return { currentLyric, currentTitle, currentWords, wordProgress };
}
