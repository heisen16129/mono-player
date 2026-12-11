import type { DownloadItem, Track } from '../../../types/music';
import { displayPath, normalizePath } from '../../../utils/path';
import { isThumbnailResource, versionedImageSource } from '../../../platform/resources';
import { positiveStableStringHash } from '../../../utils/hash';

export function downloadCoverLookup(tracks: readonly Track[]) {
  const covers = new Map<string, string>();
  for (const { path, artwork, coverVersion } of tracks) {
    if (!path || !artwork || !isThumbnailResource(artwork)) continue;
    if (!/^(?:https?:\/\/mono-image\.localhost\/|mono-image:\/\/localhost\/|\/api\/mono\/resource\/)/i.test(artwork)) continue;
    covers.set(normalizePath(displayPath(path)), versionedImageSource(artwork, coverVersion));
  }
  return (path: string) => covers.get(normalizePath(displayPath(path)));
}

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
