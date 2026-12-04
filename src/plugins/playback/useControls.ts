import { readSetting } from '../../plugin-host/ui/featureSettings';
import { onScopeDispose } from 'vue';
import { usePlayerStore } from '../../stores/player';
import type { Track } from '../../types/music';

export function usePlaybackControls(getTrack: () => Track | null) {
  const player = usePlayerStore();
  let active = true;
  onScopeDispose(() => { active = false; });
  async function run(action: 'toggle' | 'next' | 'previous') {
    const track = getTrack();
    if (!active || !track) return;
    const playback = player.requirePlayback();
    try {
      if (action === 'toggle') {
        const playing = await playback.isPlaying();
        if (!active || getTrack() !== track) return;
        if (playing) await playback.pause(readSetting('fadePlayback'));
        else await playback.resume();
      } else await playback[action]();
    } catch (error) { if (active && getTrack() === track) playback.reportError(error); }
  }
  return { toggle: () => run('toggle'), next: () => run('next'), previous: () => run('previous') };
}
