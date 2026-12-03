import { onScopeDispose, ref } from 'vue';
import { usePlayerStore } from '../../stores/player';
import type { Track } from '../../types/music';
import { isPlaybackRequestReplacedError, normalizePlaybackErrorMessage } from './utils/playback';
import { startTracks } from './startTracks';

export function useTrackPlayback(getTracks: () => Track[]) {
  const player = usePlayerStore(), error = ref<string | null>(null);
  let active = true, revision = 0;
  onScopeDispose(() => { active = false; revision++; });
  async function play(track: Track | null = null) {
    if (!active) return;
    const request = ++revision;
    error.value = null;
    player.error = null;
    try { await startTracks(player, getTracks(), track); }
    catch (cause) {
      if (!active || request !== revision || isPlaybackRequestReplacedError(cause)) return;
      error.value = normalizePlaybackErrorMessage(cause);
      player.requirePlayback().reportError(error.value);
    }
  }
  return { play, error };
}
