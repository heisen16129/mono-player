import type { Track } from '../../../types/music';
import type { PlaybackQueueEntry } from '../../../../packages/plugin-contracts/src/playback';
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

export function queueTrackForSource(
  entries: readonly PlaybackQueueEntry[],
  source: string,
  findLibraryTrack: (id: number) => Track | undefined,
) {
  const key = normalizePath(source);
  for (const entry of entries) {
    const track = typeof entry === 'number' ? findLibraryTrack(entry) : entry;
    if (track && (normalizedQueueSourceKey(track) === key || normalizePath(track.path) === key)) return track;
  }
}
