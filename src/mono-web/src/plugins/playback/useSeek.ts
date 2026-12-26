import { usePlayerStore } from '../../stores/player';
import type { Track } from '../../types/music';
import { isSameQueueSource } from './utils/queueSource';

export function usePlaybackSeek(getTrack: () => Track | null) {
  const player = usePlayerStore();
  return async (seconds: number) => {
    const track = getTrack();
    if (!track?.path || !Number.isFinite(seconds)) return;
    const playback = player.requirePlayback();
    const current = playback.current.getSnapshot().track;
    if (!current || !isSameQueueSource(current, track)) return;
    await playback.seek(Math.max(0, seconds));
  };
}
