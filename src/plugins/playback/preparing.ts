import { shallowRef } from 'vue';
import type { Track } from '../../types/music';

export const preparingPlaybackTrack = shallowRef<Track | null>(null);
let revision = 0;

export function beginPreparingPlayback(track: Track | null) {
  const request = ++revision;
  preparingPlaybackTrack.value = track?.sourceProviderId && track.sourceId ? track : null;
  return () => {
    if (request === revision) clearPreparingPlayback();
  };
}

export function clearPreparingPlayback() {
  revision++;
  preparingPlaybackTrack.value = null;
}
