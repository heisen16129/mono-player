import { watch,onScopeDispose } from 'vue';
import type {CoreSources} from '../../packages/plugin-contracts/src/sources';
import { getPluginLyricsMetadata } from '../services/pluginSearch';
import type { Track, TrackLyrics } from '../types/music';
import type { PluginSearchTrack } from '../types/plugin';
import { isPlaybackRequestReplacedError, isRemoteTrack } from '../utils/playback';
import { normalizeTrackLyrics } from '../utils/trackLyrics';
import { findPluginTrackForQueueTrack } from '../utils/onlineTrack';

type LyricsViewStatus = 'idle' | 'loading' | 'ready' | 'empty' | 'error';

interface ReadonlyRefValue<T> {
  readonly value: T;
}

interface UseOnlineLyricsLoaderOptions {
  sources:ReadonlyRefValue<CoreSources|undefined>;
  activeTrack: ReadonlyRefValue<Track | null>;
  onlineActiveTrackKey: ReadonlyRefValue<string | null>;
  getOnlineTrackKey: (track: PluginSearchTrack) => string;
  loadLocalTrackLyricsInBackground: (track: Track) => void;
  updateActiveTrackSourceLyrics: (
    lyrics: TrackLyrics,
    sourceName: string | null,
    lyricsProviderId: string,
    lyricsTrackId: string,
    lyricsTrackRaw: unknown,
  ) => void;
  updateLyricsViewStateForRequest: (track: Track, status: LyricsViewStatus, error?: string | null) => void;
}

export function useOnlineLyricsLoader({
  sources,
  activeTrack,
  onlineActiveTrackKey,
  getOnlineTrackKey,
  loadLocalTrackLyricsInBackground,
  updateActiveTrackSourceLyrics,
  updateLyricsViewStateForRequest,
}: UseOnlineLyricsLoaderOptions) {
  const onlineLyricsRequests = new Map<string, Promise<void>>();
  let generation = 0,active=true;
  onScopeDispose(()=>{active=false;generation++;onlineLyricsRequests.clear();});
  watch(
    [() => sources.value, () => onlineActiveTrackKey.value,
      () => activeTrack.value ? `${activeTrack.value.sourceProviderId}:${activeTrack.value.sourceId}:${activeTrack.value.id}` : null],
    () => { generation += 1; onlineLyricsRequests.clear(); },
    { flush: 'sync' },
  );

  watch(
    [() => sources.value, () => onlineActiveTrackKey.value,
      () => activeTrack.value ? `${activeTrack.value.sourceProviderId}:${activeTrack.value.sourceId}:${activeTrack.value.id}` : null],
    () => {
      const playbackTrack = activeTrack.value;
      if (!active || !sources.value || !playbackTrack || !isRemoteTrack(playbackTrack)
        || normalizeTrackLyrics(playbackTrack)?.lyrics.length) return;
      const track = findPluginTrackForQueueTrack(playbackTrack, { searchResults: [] });
      if (!track || onlineActiveTrackKey.value !== getOnlineTrackKey(track)) return;
      void loadOnlineTrackLyricsInBackground(track, playbackTrack);
    },
    { immediate: true, flush: 'post' },
  );

  async function loadOnlineTrackLyricsInBackground(track: PluginSearchTrack, playbackTrack: Track) {
    if(!active)return;
    const trackKey = getOnlineTrackKey(track);
    const existing = onlineLyricsRequests.get(trackKey);
    if (existing) return existing;

    const requestGeneration = generation;
    const isCurrent = () => active && requestGeneration === generation
      && onlineActiveTrackKey.value === trackKey && activeTrack.value?.id === playbackTrack.id;
    if (isCurrent()) updateActiveTrackSourceLyrics(
      { lyrics: [] }, track.providerName, track.providerId, track.id, track.sourceRaw ?? track,
    );
    const request = (async () => {
      try {
        console.info('[plugin-lyrics] request', { providerId: track.providerId, trackId: track.id, title: track.title });
        const lyrics = await getPluginLyricsMetadata(sources.value,track, {
          providerId: track.providerId,
          sourceId: track.id,
        });
        console.info('[plugin-lyrics] response', { providerId: track.providerId, trackId: track.id, count: lyrics?.lyrics.length ?? 0, current: isCurrent() });
        if (!isCurrent()) return;
        if (!lyrics) {
          updateLyricsViewStateForRequest(playbackTrack, 'empty');
          return;
        }
        updateActiveTrackSourceLyrics(
          lyrics,
          track.providerName,
          track.providerId,
          track.id,
          track.sourceRaw ?? track,
        );
        updateLyricsViewStateForRequest(playbackTrack, lyrics.lyrics.length ? 'ready' : 'empty');
      } catch (error) {
        if (!isCurrent() || isPlaybackRequestReplacedError(error)) return;
        updateLyricsViewStateForRequest(playbackTrack, 'error');
        console.warn('[plugin-lyrics] background lyrics load failed', {
          providerId: track.providerId,
          providerName: track.providerName,
          trackId: track.id,
          title: track.title,
          error,
        });
      } finally {
        if (requestGeneration === generation) onlineLyricsRequests.delete(trackKey);
      }
    })();

    onlineLyricsRequests.set(trackKey, request);
    return request;
  }

  function loadPlaybackTrackLyricsInBackground(track: PluginSearchTrack, playbackTrack: Track) {
    if (!isRemoteTrack(playbackTrack)) {
      void loadLocalTrackLyricsInBackground(playbackTrack);
      return;
    }
    void loadOnlineTrackLyricsInBackground(track, playbackTrack);
  }

  return {
    loadOnlineTrackLyricsInBackground,
    loadPlaybackTrackLyricsInBackground,
  };
}
