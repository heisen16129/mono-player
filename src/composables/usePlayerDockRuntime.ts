import { onBeforeUnmount, ref, watch, type ComputedRef, type Ref } from 'vue';
import { useRustPlaybackListeners } from './useRustPlaybackListeners';
import {
  type RustPlayerState,
  type RustQueueSnapshot,
} from '../services/playerBackend';
import { usePlayerStore } from '../stores/player';
import type { Track } from '../types/music';
import { queueTrackForSource, isSameQueueSource } from '../utils/queueSource';

interface PlayerDockProgressRuntime {
  setPlaybackTime: (value: number) => void;
  startSmoothProgress: () => void;
  stopSmoothProgress: (syncExternal?: boolean) => void;
  syncPlaybackTimeFromRust: (position: number, playing: boolean) => void;
  syncSmoothProgressBase: () => void;
}

interface PlayerDockRuntimeOptions {
  activeTrack: ComputedRef<Track | null>;
  isPlaying: Ref<boolean>;
  isPreparingActiveTrack: ComputedRef<boolean>;
  playbackRate: Ref<number>;
  progress: PlayerDockProgressRuntime;
  restoreRequestId: ComputedRef<number>;
  restoreTime: ComputedRef<number>;
  rustBackendActive: Ref<boolean>;
  togglePlaybackRequestId: ComputedRef<number>;
  onOutputDeviceFallback: (previousDeviceId: string) => void;
  onPlaybackError: (error: unknown) => void;
  onPlaybackNotice: (message: string) => void;
  onPlaybackStateChange: (isPlaying: boolean) => void;
  onSeamlessAdvance: (track: Track) => void;
}

const FADE_STATE_HOLD_MS = 900;
const playbackRates = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2] as const;

export function usePlayerDockRuntime({
  activeTrack,
  isPlaying,
  isPreparingActiveTrack,
  playbackRate,
  progress,
  restoreRequestId,
  restoreTime,
  rustBackendActive,
  togglePlaybackRequestId,
  onOutputDeviceFallback,
  onPlaybackError,
  onPlaybackNotice,
  onPlaybackStateChange,
  onSeamlessAdvance,
}: PlayerDockRuntimeOptions) {
  const player = usePlayerStore();
  const rustQueueSnapshot = ref<RustQueueSnapshot | null>(null);
  const volume = ref(72);
  const isMuted = ref(false);
  let seamlessQueuedSource = '';
  let rustPlaybackStateHoldUntil = 0;
  let disposed = false;
  let resumeRevision = 0;


  function normalizedBackendPath(path: string | null | undefined) {
    return (path ?? '').replace(/\\/g, '/').toLocaleLowerCase();
  }

  function playbackTrackIdentity(track: Track | null | undefined) {
    if (!track) return '';
    const providerId = track.sourceProviderId?.trim();
    const sourceId = track.sourceId?.trim();
    if (providerId && sourceId) return `plugin:${providerId}:${sourceId}`;
    return `${track.id}:${track.path}`;
  }

  function isActiveRustPath(path: string | null | undefined) {
    const normalizedPath = normalizedBackendPath(path);
    return !!normalizedPath && (normalizedPath === normalizedBackendPath(activeTrack.value?.path)
      || normalizedPath === normalizedBackendPath(rustQueueSnapshot.value?.currentSource)
      || normalizedPath === normalizedBackendPath(seamlessQueuedSource));
  }

  function holdRustPlaybackStoppedState() {
    rustPlaybackStateHoldUntil = player.settings.fadePlayback ? Date.now() + FADE_STATE_HOLD_MS : 0;
  }

  async function resumeAudio() {
    if (disposed || !activeTrack.value?.path) return;
    const service = player.requirePlayback(), revision = ++resumeRevision, path = activeTrack.value.path;
    const current = () => !disposed && revision === resumeRevision && activeTrack.value?.path === path && player.getPlaybackService() === service;

    try {
      rustPlaybackStateHoldUntil = 0;
      await service.resume();
      if (!current()) return;
      rustBackendActive.value = true;
      isPlaying.value = true;
      progress.syncSmoothProgressBase();
      progress.startSmoothProgress();
      onPlaybackStateChange(true);
    } catch (error) {
      if (!current()) return;
      rustBackendActive.value = false;
      isPlaying.value = false;
      onPlaybackStateChange(false);
      onPlaybackError(error);
    }
  }

  async function loadSource(startTime = 0) {
    if (!activeTrack.value?.path) return;

    progress.setPlaybackTime(0);
    isPlaying.value = false;
    rustBackendActive.value = false;
    if (startTime > 0) {
      progress.setPlaybackTime(startTime);
    }
  }

  async function togglePlayback() {
    if (!activeTrack.value?.path) return;

    if (isPlaying.value) {
      holdRustPlaybackStoppedState();
      isPlaying.value = false;
      progress.stopSmoothProgress();
      onPlaybackStateChange(false);
      try {
        await player.requirePlayback().pause(player.settings.fadePlayback);
      } catch (error) {
        isPlaying.value = true;
        progress.syncSmoothProgressBase();
        progress.startSmoothProgress();
        onPlaybackStateChange(true);
        onPlaybackError(error);
        return;
      }
      return;
    }

    if (isPreparingActiveTrack.value) return;
    await resumeAudio();
  }

  function applyVolume() {
    void player.getPlaybackService()?.setVolume(isMuted.value ? 0 : volume.value / 100).catch(onPlaybackError);
  }

  function changePlaybackRate(nextRate: number) {
    playbackRate.value = Math.min(2, Math.max(0.5, nextRate));
    progress.syncSmoothProgressBase();
    void player.getPlaybackService()?.setSpeed(playbackRate.value).catch(onPlaybackError);
  }

  function changeVolume(value: number) {
    volume.value = value;
    if (volume.value > 0) {
      isMuted.value = false;
    } else {
      isMuted.value = true;
    }
    applyVolume();
  }

  function toggleMute() {
    isMuted.value=!isMuted.value;
    void player.getPlaybackService()?.setMuted(isMuted.value).catch(onPlaybackError);
  }

  function stopPlayback() {
    resumeRevision++;
    if (rustBackendActive.value) {
      holdRustPlaybackStoppedState();
      void player.requirePlayback().stop(player.settings.fadePlayback);
    }
    isPlaying.value = false;
    progress.stopSmoothProgress();
    onPlaybackStateChange(false);
  }

  function handleRustPlaybackState(state: RustPlayerState) {
    volume.value=Math.round(Math.min(1,Math.max(0,state.volume))*100);
    isMuted.value=state.isMuted===true || volume.value===0;
    playbackRate.value=state.speed;
    if (!isActiveRustPath(state.currentPath)) {
      if (rustBackendActive.value || isPlaying.value) {
        rustBackendActive.value = false;
        isPlaying.value = false;
        progress.stopSmoothProgress();
        onPlaybackStateChange(false);
      }
      return;
    }

    rustBackendActive.value = true;
    const isHoldingStoppedState = !isPlaying.value && state.isPlaying && Date.now() < rustPlaybackStateHoldUntil;
    if (isHoldingStoppedState) {
      progress.stopSmoothProgress();
      return;
    }

    progress.syncPlaybackTimeFromRust(state.position, state.isPlaying);

    if (!state.isPlaying) {
      rustPlaybackStateHoldUntil = 0;
    }

    if (isPlaying.value !== state.isPlaying) {
      isPlaying.value = state.isPlaying;
    }
    onPlaybackStateChange(state.isPlaying);
  }

  watch(
    restoreRequestId,
    async () => {
      if (!restoreRequestId.value || !activeTrack.value?.path) return;
      await loadSource(restoreTime.value);
    },
    { flush: 'post', immediate: true },
  );

  watch(
    () => playbackTrackIdentity(activeTrack.value),
    () => {
      progress.setPlaybackTime(0);
    },
  );

  watch(
    isPreparingActiveTrack,
    (preparing) => {
      if (!preparing) return;
      rustBackendActive.value = false;
      isPlaying.value = false;
      progress.setPlaybackTime(0);
      progress.stopSmoothProgress();
    },
  );

  watch(
    togglePlaybackRequestId,
    async () => {
      await togglePlayback();
    },
    { flush: 'post' },
  );

  watch(
    () => activeTrack.value?.path,
    (path) => {
      if (seamlessQueuedSource && normalizedBackendPath(path) === normalizedBackendPath(seamlessQueuedSource)) {
        seamlessQueuedSource = '';
      }
    },
  );

  useRustPlaybackListeners({
    onAdvanced: ({ source, track, position }) => {
      progress.setPlaybackTime(position);
      if (track) {
        onSeamlessAdvance(track);
      }
      seamlessQueuedSource = source;
    },
    onState: handleRustPlaybackState,
    onQueue: (snapshot) => {
      rustQueueSnapshot.value = snapshot;
      const track = snapshot.currentSource ? queueTrackForSource(snapshot.tracks, snapshot.currentSource) : null;
      if (track && (!activeTrack.value || !isSameQueueSource(activeTrack.value, track))) {
        onSeamlessAdvance(track);
        seamlessQueuedSource = snapshot.currentSource!;
      }
    },
    onError: (message) => {
      rustBackendActive.value = false;
      isPlaying.value = false;
      progress.stopSmoothProgress();
      onPlaybackStateChange(false);
      onPlaybackNotice(message);
    },
    onOutputDeviceFallback: (event) => {
      onOutputDeviceFallback(event.previousDeviceId);
    },
    onEnded: () => {
      if (!rustBackendActive.value) return;

      isPlaying.value = false;
      rustBackendActive.value = false;
      progress.stopSmoothProgress();
      onPlaybackStateChange(false);
    },
  });

  onBeforeUnmount(() => {
    disposed = true;
    resumeRevision++;
    progress.stopSmoothProgress();
  });

  return {
    changePlaybackRate,
    changeVolume,
    isMuted,
    isPlaying,
    playbackRate,
    playbackRates,
    rustBackendActive,
    stopPlayback,
    toggleMute,
    togglePlayback,
    volume,
  };
}
