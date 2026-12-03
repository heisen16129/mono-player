import type { DownloadItem, Track } from '../../../types/music';
import { normalizePath } from '../../../utils/path';
import { positiveStableStringHash } from '../../../utils/hash';

export function createDownloadTrack(item: DownloadItem): Track {
  return {
    id: -positiveStableStringHash(`download:${item.id}`),
    path: item.status === 'downloaded' ? item.filePath ?? '' : '',
    title: item.title,
    artist: item.artist,
    album: item.album,
    duration: item.duration,
    artwork: item.artwork ?? null,
    sourceId: item.sourceId,
    sourceName: item.sourceName,
  };
}

export function downloadTrackIdentityKey(track: Track) {
  const path = normalizePath(track.path);
  return path ? `path:${path}` : `id:${track.id}`;
}
