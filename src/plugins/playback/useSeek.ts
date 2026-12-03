import { onScopeDispose } from 'vue';
import { usePlayerStore } from '../../stores/player';
import type { Track } from '../../types/music';
import { normalizePath } from '../../utils/path';
import { isSameQueueSource } from './utils/queueSource';
import { startTracks } from './startTracks';

export function usePlaybackSeek(getTrack: () => Track | null) {
  const player = usePlayerStore();
  let active = true, revision = 0;
  onScopeDispose(() => { active = false; revision++; });
  return async (seconds: number) => {
    const track = getTrack(), epoch = ++revision;
    if (!active || !track?.path || !Number.isFinite(seconds)) return;
    const current = () => active && epoch === revision && getTrack() === track;
    const playback = player.requirePlayback();
    try {
      const state = await playback.readState();
      if (!current()) return;
      const loaded = state.currentPath && (normalizePath(state.currentPath) === normalizePath(track.path)
        || (player.currentTrack && isSameQueueSource(player.currentTrack, track) && state.isPlaying));
      if (loaded) { await playback.seek(Math.max(0, seconds)); return; }
      const snapshot = await playback.readQueue();
      if (!current()) return;
      const tracks = snapshot.tracks.length ? snapshot.tracks : player.queue;
      const hasTrack = tracks.some(item => isSameQueueSource(item, track));
      await startTracks(player, hasTrack ? tracks : [track], track, Math.max(0, seconds));
    } catch (error) { if (current()) throw error; }
  };
}
