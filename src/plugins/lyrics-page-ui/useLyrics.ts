import { computed, type Ref } from 'vue';
import { localLyricsResult } from '../local-lyrics-service/playback';
import { onlineLyricsResult } from '../lyrics-search/playback';
import { usePlaybackLyricFormat } from '../lyrics-search/useFormat';
import { lyricTrackKey } from '../lyrics-search/formatSelection';
import { isRemoteTrack } from '../playback/utils/playback';
import { isSameTrackForMetadata } from '../track-info/utils/trackRuntimeMetadata';
import { normalizeTrackLyrics } from '../lyrics-parser/utils/trackLyrics';
import type { Track } from '../../types/music';

// Reads provider-owned results; it never requests lyrics or mutates song state.
export function usePlaybackLyricsState(activeTrack: Readonly<Ref<Track | null>>, isPreparing: Readonly<Ref<boolean>>) {
  const playbackLyricMetadata = computed(() => normalizeTrackLyrics(activeTrack.value));
  const lyricsViewState = computed(() => {
    const track = activeTrack.value;
    if (!track) return { status: 'idle' as const, error: null };
    if (isPreparing.value) return { status: 'loading' as const, error: null };
    if (playbackLyricMetadata.value) return { status: 'ready' as const, error: null };
    const result = (isRemoteTrack(track) ? onlineLyricsResult : localLyricsResult).value;
    return result && isSameTrackForMetadata(result.track, track) ? { status: result.status === 'ready' ? 'empty' as const : result.status, error: result.error } : { status: 'loading' as const, error: null };
  });
  const formats = usePlaybackLyricFormat({ activeTrack, playbackLyricMetadata, lyricsTrackKey: lyricTrackKey });
  return { ...formats, playbackLyricMetadata, lyricsViewState, activeLyricsViewStatus: computed(() => lyricsViewState.value.status) };
}
