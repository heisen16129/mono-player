import type { Track } from '../../../../types/music';

export function downloadTrackKey(track: Track) {
  const sourceName = track.sourceName ?? '本地';
  const sourceId = track.sourceId ?? String(track.id);
  return `${sourceName}:${sourceId}`;
}
