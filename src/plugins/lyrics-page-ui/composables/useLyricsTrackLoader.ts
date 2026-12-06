import { computed, getCurrentInstance, onScopeDispose, watch, type ComputedRef, type Ref } from 'vue';
import type { LyricsParser } from '../../../../packages/plugin-contracts/src/lyrics';
import type { LyricLine, TrackLyrics } from '../../../types/music';


export function useLyricsTrackLoader(options: {
  parser: Readonly<Ref<LyricsParser | undefined>>;
  activeLyrics: ComputedRef<TrackLyrics | null | undefined>;
  activeTrackIdentityKey: ComputedRef<string>;
  isLoadingLyrics: Ref<boolean>;
  isLyricSyncOpen: Ref<boolean>;
  lyricFormat: ComputedRef<string | null>;
  lines: Ref<LyricLine[]>;
  lyricTimeOffset: Ref<number>;
}) {
  let lyricsLoadRequestId = 0;
  const view = getCurrentInstance()?.uid;
  onScopeDispose(() => { lyricsLoadRequestId += 1; });
  const variant = computed(() => {
    const variants = options.activeLyrics.value?.lyrics;
    return variants?.find(item => item.format === options.lyricFormat.value) ?? variants?.[0];
  });

  watch(options.activeTrackIdentityKey, () => {
    options.lyricTimeOffset.value = 0;
    options.isLyricSyncOpen.value = false;
  }, { flush: 'sync' });

  watch(
    [options.activeTrackIdentityKey, () => variant.value?.content, () => variant.value?.format, () => options.parser.value],
    async ([identityKey, content, format, parser], previous) => {
      const requestId = ++lyricsLoadRequestId;
      options.lines.value = [];
      if (!identityKey || !content || !format || !parser) {
        options.isLoadingLyrics.value = false;
        return;
      }

      options.isLoadingLyrics.value = true;
      try {
        const [oldTrack, oldContent, oldFormat, oldParser] = previous;
        console.info('[lyrics-parse] main', {
          view, requestId, track: identityKey, previousTrack: oldTrack, format, length: content.length,
          initial: oldTrack === undefined, contentChanged: content !== oldContent,
          formatChanged: format !== oldFormat, parserChanged: parser !== oldParser,
        });
        const document = await parser.parse({ content, format });
        if (requestId !== lyricsLoadRequestId) return;
        options.lines.value = document?.lines ?? [];
      } catch {
        if (requestId === lyricsLoadRequestId) {
          options.lines.value = [];
          console.warn('Lyrics parsing failed');
        }
      } finally {
        if (requestId !== lyricsLoadRequestId) return;
        options.isLoadingLyrics.value = false;
      }
    },
    { immediate: true, flush: 'pre' },
  );
}
