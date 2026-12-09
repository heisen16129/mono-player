import { readSetting } from '../../plugin-host/ui/featureSettings';
import { onScopeDispose } from 'vue';
import { usePlayerStore } from '../../stores/player';
import type { Track } from '../../types/music';

export function usePlaybackControls(getTrack: () => Track | null, isPlaying: () => boolean) {
  const player = usePlayerStore();
  let active = true;
  onScopeDispose(() => { active = false; });
  async function toggle() {
    const track = getTrack();
    if (!active || !track) return;
    const playback = player.requirePlayback();
    try {
      if (isPlaying()) await playback.pause(readSetting('fadePlayback'));
      else await playback.resume();
    } catch (error) { if (active && getTrack() === track) playback.reportError(error); }
  }
  return { toggle };
}
