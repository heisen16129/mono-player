import { shallowRef } from 'vue';
import type { Track } from '../../types/music';

export const preparingPlaybackTrack = shallowRef<Track | null>(null);
export function beginPreparingPlayback(track: Track | null) {
  preparingPlaybackTrack.value = track;
}
export function clearPreparingPlayback() { preparingPlaybackTrack.value = null; }
