import { shallowRef } from 'vue';
import type { Track } from '../../types/music';

export const selectedTrack = shallowRef<Track | null>(null);
export function selectTrack(track: Track) { selectedTrack.value = track; }
