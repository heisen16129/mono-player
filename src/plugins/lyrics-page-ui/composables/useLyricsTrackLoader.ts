import { nextTick, onScopeDispose, watch, type ComputedRef, type Ref } from 'vue';
import type { LyricsParser } from '../../../../packages/plugin-contracts/src/lyrics';
import type { LyricLine, Track, TrackLyrics } from '../../../types/music';


export function useLyricsTrackLoader(options: {
  parser: Readonly<Ref<LyricsParser | undefined>>;
  activeArtwork: ComputedRef<string | null | undefined>;
  activeLyrics: ComputedRef<TrackLyrics | null | undefined>;
  activeTrack: ComputedRef<Track | null>;
  activeTrackIdentityKey: ComputedRef<string>;
  isLoadingLyrics: Ref<boolean>;
  isLyricSyncOpen: Ref<boolean>;
  lyricFormat: ComputedRef<string | null>;
  lines: Ref<LyricLine[]>;
  lyricTimeOffset: Ref<number>;
}) {
  let lyricsLoadRequestId = 0;
  onScopeDispose(() => { lyricsLoadRequestId += 1; });

  watch(
    () => [
      options.activeTrackIdentityKey.value,
      options.activeTrack.value?.path,
      options.activeTrack.value?.title,
      options.activeTrack.value?.artist,
      options.activeArtwork.value,
      options.activeLyrics.value?.lyrics,
      options.lyricFormat.value,
      options.activeTrack.value?.coverVersion,
      options.parser.value,
    ] as const,
    async ([identityKey, path, _title, _artist, _artwork, _lyrics, lyricFormat, _coverVersion], previousValue) => {
      const requestId = ++lyricsLoadRequestId;
      options.isLoadingLyrics.value = Boolean(identityKey && path);
      const previousIdentityKey = previousValue?.[0] ?? null;
      if (identityKey !== previousIdentityKey) {
        options.lines.value = [];
        await nextTick();
        if (requestId !== lyricsLoadRequestId) return;
      }
      options.lyricTimeOffset.value = 0;
      options.isLyricSyncOpen.value = false;
      if (!identityKey || !path) {
        options.isLoadingLyrics.value = false;
        options.lines.value = [];
        return;
      }

      try {
        const variant = options.activeLyrics.value?.lyrics.find((item) => item.format === lyricFormat)
          ?? options.activeLyrics.value?.lyrics[0]
          ?? null;
        const document = await options.parser.value?.parse({
            content: variant?.content ?? null,
            format: variant?.format ?? null,
          });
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
    { immediate: true, flush: 'sync' },
  );
}
