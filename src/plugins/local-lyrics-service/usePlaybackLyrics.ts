import { computed, onScopeDispose, watch } from 'vue';
import type { LocalLyricsSource } from '../../../packages/plugin-contracts/src/lyrics';
import type { Track, TrackLyrics } from '../../types/music';
import { normalizePath } from '../../utils/path';
import { normalizeTrackLyrics } from '../lyrics-parser/utils/trackLyrics';
import { isSameQueueSource } from '../playback/utils/queueSource';

type LyricsViewStatus = 'idle' | 'loading' | 'ready' | 'empty' | 'error';

interface ReadonlyRefValue<T> {
  readonly value: T;
}

interface UseLocalLyricsLoaderOptions {
  localLyricsSource: ReadonlyRefValue<LocalLyricsSource | undefined>;
  activeTrack: ReadonlyRefValue<Track | null>;
  currentPlaybackTrack: ReadonlyRefValue<Track | null>;
  isPreparingActiveTrack: ReadonlyRefValue<boolean>;
  onlineActiveTrack: ReadonlyRefValue<Track | null>;
  isRemoteTrack: (track: Track) => boolean;
  applyLocalTrackLyrics: (track: Track, lyrics: TrackLyrics | null) => void;
  updateLyricsViewStateForRequest: (track: Track, status: LyricsViewStatus, error?: string | null) => void;
}

export function useLocalLyricsLoader({
  localLyricsSource,
  activeTrack,
  currentPlaybackTrack,
  isPreparingActiveTrack,
  onlineActiveTrack,
  isRemoteTrack,
  applyLocalTrackLyrics,
  updateLyricsViewStateForRequest,
}: UseLocalLyricsLoaderOptions) {
  const localLyricsRequests = new Map<string, Promise<TrackLyrics | null>>();
  let requestId = 0;
  onScopeDispose(() => {
    requestId += 1;
    localLyricsRequests.clear();
  });

  const playbackLyricMetadata = computed(() => normalizeTrackLyrics(activeTrack.value));
  const hasPlaybackResult = computed(() => {
    const track = activeTrack.value;
    const current = currentPlaybackTrack.value;
    return Boolean(track && current && isSameQueueSource(track, current));
  });

  function localLyricsRequestKey(track: Track) {
    return JSON.stringify([normalizePath(track.path), track.title, track.artist]);
  }

  function requestLocalTrackLyrics(track: Track) {
    const key = localLyricsRequestKey(track);
    const existing = localLyricsRequests.get(key);
    if (existing) return existing;

    const source = localLyricsSource.value;
    if (!source) return Promise.resolve(null);
    const request = source.resolve(track)
      .finally(() => {
        if (localLyricsRequests.get(key) === request) localLyricsRequests.delete(key);
      });
    localLyricsRequests.set(key, request);
    return request;
  }

  async function loadLocalTrackLyricsInBackground(track: Track) {
    const currentRequest = ++requestId;
    const isCurrent = () => currentRequest === requestId
      && activeTrack.value?.id === track.id
      && normalizePath(activeTrack.value?.path ?? '') === normalizePath(track.path);
    if (isCurrent()) { updateLyricsViewStateForRequest(track, 'loading'); applyLocalTrackLyrics(track, null); }
    try {
      const lyrics = await requestLocalTrackLyrics(track);
      if (!isCurrent()) return;
      applyLocalTrackLyrics(track, lyrics);
      if (!lyrics?.lyrics.length) {
        updateLyricsViewStateForRequest(track, 'empty');
        return;
      }
      updateLyricsViewStateForRequest(track, 'ready');
    } catch (error) {
      if (!isCurrent()) return;
      updateLyricsViewStateForRequest(track, 'empty');
      console.warn('[local-lyrics] background lyrics load failed', {
        path: track.path,
        title: track.title,
        error,
      });
    }
  }

  watch(
    [() => JSON.stringify([activeTrack.value?.id,
      activeTrack.value ? localLyricsRequestKey(activeTrack.value) : null,
      Boolean(onlineActiveTrack.value)]),
      () => localLyricsSource.value, hasPlaybackResult, () => isPreparingActiveTrack.value],
    () => {
      requestId += 1;
      localLyricsRequests.clear();
      const track = activeTrack.value;
      if (!track || isPreparingActiveTrack.value || onlineActiveTrack.value || isRemoteTrack(track)) return;
      if (hasPlaybackResult.value) {
        updateLyricsViewStateForRequest(track, normalizeTrackLyrics(track) ? 'ready' : 'empty');
        return;
      }
      void loadLocalTrackLyricsInBackground(track);
    },
    { immediate: true, flush: 'sync' },
  );

  watch(
    () => activeTrack.value,
    (track, previous) => {
      if (!track || !previous?.associatedLyrics?.lyrics.length || track.associatedLyrics?.lyrics.length
        || track.id !== previous.id || localLyricsRequestKey(track) !== localLyricsRequestKey(previous)
        || isPreparingActiveTrack.value || onlineActiveTrack.value || isRemoteTrack(track)) return;
      localLyricsRequests.delete(localLyricsRequestKey(track));
      void loadLocalTrackLyricsInBackground(track);
    },
    { flush: 'post' },
  );

  return {
    playbackLyricMetadata,
  };
}
