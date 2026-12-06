import type { Track } from '../../../types/music';
import { artistLabel } from '../../../utils/artist';

export function filterLibraryTracks(tracks: Track[], keyword: string) {
  if (!keyword) return tracks;
  return tracks.filter(track => track.title.toLowerCase().includes(keyword)
    || artistLabel(track.artist, '').toLowerCase().includes(keyword)
    || (track.album ?? '').toLowerCase().includes(keyword));
}

export function trackStatistics(tracks: Track[]) {
  return { count: tracks.length, totalSeconds: tracks.reduce((total, track) => total + (track.duration ?? 0), 0) };
}
