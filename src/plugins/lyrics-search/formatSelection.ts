import { shallowRef } from 'vue';
import type { Track } from '../../types/music';

export const selectedLyricFormatByTrack = shallowRef(new Map<string, string>());
export function lyricTrackKey(track: Track | null) {
  if (!track) return '';
  const provider = track.sourceProviderId?.trim(), id = track.sourceId?.trim();
  return provider && id ? `plugin:${provider}:${id}` : `${track.id}:${track.path}`;
}
export function selectLyricFormat(track: Track | null, format: string | null) {
  const key = lyricTrackKey(track);
  if (key && format) selectedLyricFormatByTrack.value = new Map(selectedLyricFormatByTrack.value).set(key, format);
}
