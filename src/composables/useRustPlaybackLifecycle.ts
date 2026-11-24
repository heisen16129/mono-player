import { onScopeDispose, type Ref } from 'vue';
import {
  type RustPlaybackAdvancedEvent,
  type RustQueueSnapshot,
} from '../services/playerBackend';
import type { usePlayerStore } from '../stores/player';
import type { Track } from '../types/music';
import { isPlaybackRequestReplacedError } from '../utils/playback';

interface UseRustPlaybackLifecycleOptions {
  playbackTime: Ref<number>;
  rustPlaybackQueue: Ref<Track[]>;
  player: ReturnType<typeof usePlayerStore>;
  crossfadeDurationMs: number;
  handleRustPlaybackAdvanced: (event: RustPlaybackAdvancedEvent) => void;
  handleRustQueueSnapshot: (snapshot: RustQueueSnapshot, restoreCurrent?: boolean) => void;
}

export function useRustPlaybackLifecycle({
  playbackTime,
  rustPlaybackQueue,
  player,
  crossfadeDurationMs,
  handleRustPlaybackAdvanced,
  handleRustQueueSnapshot,
}: UseRustPlaybackLifecycleOptions) {
  let active = true;
  let restoreRevision = 0;
  let startRevision = 0;
  let stopRestoreListener: (() => void) | null = null;
  onScopeDispose(() => {active=false;restoreRevision++;startRevision++;stopRestoreListener?.();stopRestoreListener=null;});
  async function startRustPlaybackQueue(tracks: Track[], requestedTrack: Track | null, startPosition = 0) {
    if (!active) return false;
    const service = player.requirePlayback(), revision = ++startRevision;
    restoreRevision++;stopRestoreListener?.();stopRestoreListener=null;
    const current = () => active && revision === startRevision && player.getPlaybackService() === service;
    const playbackTracks = tracks;
    try {
      const snapshot = await service.startQueue({
        tracks:playbackTracks,
        requestedSource:requestedTrack?.path ?? null,
        playbackMode:player.playbackMode,
        seamlessPlayback:player.settings.seamlessPlayback,
        crossfadePlayback:player.settings.crossfadePlayback,
        crossfadeDurationMs,
        startPosition,
      });
      if (!current()) return false;
      handleRustQueueSnapshot(snapshot);
      playbackTime.value = startPosition;
      return true;
    } catch (error) {
      if (!current() || isPlaybackRequestReplacedError(error)) return false;
      throw error;
    }
  }

  async function restoreRustPlaybackQueue(track: Track, currentTime: number) {
    if (!active) return;
    startRevision++;
    const service = player.requirePlayback();
    const revision = ++restoreRevision;
    stopRestoreListener?.();
    stopRestoreListener = null;
    const current = () => active && revision === restoreRevision && player.getPlaybackService() === service;
    const playbackTracks = player.queue;
    if (playbackTracks.length === 0) return;

    let stopAdvancedListener: (() => void) | null = null;
    try {
      stopAdvancedListener = await service.on('advanced',(event) => {
        if (current()) handleRustPlaybackAdvanced(event);
        stopAdvancedListener?.();
        stopAdvancedListener = null;
      });
      if (!current()) {stopAdvancedListener();return;}
      stopRestoreListener = stopAdvancedListener;
      const snapshot = await service.restoreQueue({
        tracks:playbackTracks,
        currentSource:track.path || null,
        currentTime,
        playbackMode:player.playbackMode,
        seamlessPlayback:player.settings.seamlessPlayback,
        crossfadePlayback:player.settings.crossfadePlayback,
        crossfadeDurationMs,
      });
      if (current()) {
        handleRustQueueSnapshot(snapshot, true);
        playbackTime.value = currentTime;
      }
    } catch {
      stopAdvancedListener?.();
      if (current() && player.queue === playbackTracks) rustPlaybackQueue.value = playbackTracks;
    }
  }

  return {
    restoreRustPlaybackQueue,
    startRustPlaybackQueue,
  };
}
