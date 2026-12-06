import { ref, watch, type Ref } from 'vue';
import type { LyricsParser } from '../../../../packages/plugin-contracts/src/lyrics';
import type { LyricLine, Track } from '../../../types/music';

interface DesktopLyricsLoaderOptions {
  parser: Readonly<Ref<LyricsParser | undefined>>;
  activeTrack: Readonly<Ref<Track | null>>;
  lyricContent: Readonly<Ref<string | null>>;
  lyricFormat: Readonly<Ref<string | null>>;
}

export function useDesktopLyricsLoader({ parser, activeTrack, lyricContent, lyricFormat }: DesktopLyricsLoaderOptions) {
  const lyricLines = ref<LyricLine[]>([]);
  const isLoading = ref(false);
  let lyricsLoadRequestId = 0;

  watch(
    () => [activeTrack.value?.path, lyricContent.value, lyricFormat.value, parser.value] as const,
    async ([path, content, format]) => {
      const requestId = (lyricsLoadRequestId += 1);
      lyricLines.value = [];
      if (!path && !content) {
        isLoading.value = false;
        return;
      }

      isLoading.value = true;
      try {
        const document = await parser.value?.parse({content, format});
        if (requestId !== lyricsLoadRequestId) return;
        lyricLines.value = document?.lines ?? [];
      } catch {
        if (requestId === lyricsLoadRequestId) console.warn('Desktop lyrics parsing failed');
      } finally {
        if (requestId === lyricsLoadRequestId) {
          isLoading.value = false;
        }
      }
    },
    { immediate: true },
  );

  function stopLyricsLoading() {
    lyricsLoadRequestId += 1;
    isLoading.value = false;
  }

  return {
    isLoading,
    lyricLines,
    stopLyricsLoading,
  };
}
