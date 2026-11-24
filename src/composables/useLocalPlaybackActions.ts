import type { usePlayerStore } from '../stores/player';
import type { Track } from '../types/music';
import { normalizePlaybackErrorMessage } from '../utils/playback';

interface ReadonlyRefValue<T> {
  readonly value: T;
}

interface UseLocalPlaybackActionsOptions {
  player: ReturnType<typeof usePlayerStore>;
  rustPlaybackQueue: ReadonlyRefValue<Track[]>;
  visibleTracks: ReadonlyRefValue<Track[]>;
  startRustPlaybackQueue: (tracks: Track[], requestedTrack: Track | null, startPosition?: number) => Promise<boolean>;
}

export function useLocalPlaybackActions({
  player,
  rustPlaybackQueue,
  visibleTracks,
  startRustPlaybackQueue,
}: UseLocalPlaybackActionsOptions) {
  async function start(tracks: Track[], track: Track | null) {
    player.error = null;
    try {
      await startRustPlaybackQueue(tracks, track);
    } catch (error) {
      player.error = normalizePlaybackErrorMessage(error);
    }
  }

  async function playTrack(track: Track) {
    await start(visibleTracks.value, track);
  }

  async function playFavoriteTracks() {
    await start(visibleTracks.value, null);
  }

  async function playQueueTrack(track: Track) {
    await start(rustPlaybackQueue.value.length ? rustPlaybackQueue.value : [track], track);
  }

  return {
    playFavoriteTracks,
    playQueueTrack,
    playTrack,
  };
}
