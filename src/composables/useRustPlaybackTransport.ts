import {onScopeDispose} from 'vue';
import type { RustQueueSnapshot } from '../services/playerBackend';
import type { usePlayerStore } from '../stores/player';
import { isPlaybackRequestReplacedError, normalizePlaybackErrorMessage } from '../utils/playback';

interface UseRustPlaybackTransportOptions {
  player: ReturnType<typeof usePlayerStore>;
  clearPreparingPlaybackState: () => void;
  handleRustQueueSnapshot: (snapshot: RustQueueSnapshot) => void;
  showToast: (message: string) => void;
}

export function useRustPlaybackTransport({
  player,
  clearPreparingPlaybackState,
  handleRustQueueSnapshot,
  showToast,
}: UseRustPlaybackTransportOptions) {
  let active=true, revision=0;
  onScopeDispose(()=>{active=false;revision++;});
  async function navigate(direction:'next' | 'previous') {
    if (!active) return;
    const service=player.requirePlayback(), request=++revision;
    const current=()=>active && request===revision && player.getPlaybackService()===service;
    try {
      const snapshot=await service[direction]();
      if(current())handleRustQueueSnapshot(snapshot);
    } catch (error) {
      if (!current() || isPlaybackRequestReplacedError(error)) return;
      const message = normalizePlaybackErrorMessage(error, direction==='next' ? '切换下一首失败' : '切换上一首失败');
      player.error = null;
      showToast(message);
    }
  }
  const playPreviousTrack=()=>navigate('previous');
  const playNextTrack=()=>navigate('next');

  async function handlePlaybackFailure(message: string) {
    clearPreparingPlaybackState();
    player.error = null;
    // The host applies the configured failure action and publishes playback state.
    showToast(message);
  }

  return {
    handlePlaybackFailure,
    playNextTrack,
    playPreviousTrack,
  };
}
