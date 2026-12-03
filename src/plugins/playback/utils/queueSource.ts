import type { Track } from '../../../types/music';
import { normalizePath } from '../../../utils/path';

export function queueSourceKey(track: Track) {
  const providerId = track.sourceProviderId?.trim();
  const sourceId = track.sourceId?.trim();
  if (providerId && sourceId) return `plugin://${providerId}/${sourceId}`;
  return track.path;
}

export function normalizedQueueSourceKey(track: Track) {
  return normalizePath(queueSourceKey(track));
}

export function isSameQueueSource(left: Track, right: Track) {
  return normalizedQueueSourceKey(left) === normalizedQueueSourceKey(right);
}

export function queueTrackForSource(tracks: Track[], source: string) {
  const key = normalizePath(source);
  return tracks.find(track => normalizedQueueSourceKey(track) === key || normalizePath(track.path) === key);
}
