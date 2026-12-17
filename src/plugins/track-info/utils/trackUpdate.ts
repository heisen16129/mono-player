import { isSameTrackForMetadata } from './trackRuntimeMetadata';
import type { Track } from '../../../types/music';
import type { TrackUpdate } from '../../../types/trackUpdate';
import { isTrackOriginalResource } from '../../../platform/resources';
const pathKey = (path: string) => path.trim().replace(/\\/g, '/').toLocaleLowerCase();
export function applyTrackUpdate(track: Track, update: TrackUpdate): Track {
  const matches = update.track ? isSameTrackForMetadata(track, update.track) : update.id !== undefined && track.id === update.id
    || update.path !== undefined && pathKey(track.path) === pathKey(update.path);
  if (!matches) return track;
  const next = { ...track, ...update.patch };
  if (isTrackOriginalResource(track.artwork)) next.artwork = track.artwork;
  return next;
}
