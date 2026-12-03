import type { PlaybackQueueSnapshot } from '../../../packages/plugin-contracts/src/playback';
import { beginPreparingPlayback, clearPreparingPlayback } from './preparing';
import { queueTrackForSource } from './utils/queueSource';

function navigationTrack(queue: PlaybackQueueSnapshot | null, direction: 1 | -1, mode = queue?.playbackMode) {
  if (!queue?.sources.length || mode === 'once') return null;
  const sources = queue.sources;
  const indexed = queue.currentIndex;
  const found = queue.currentSource ? sources.indexOf(queue.currentSource) : -1;
  const current = indexed != null && indexed >= 0 && indexed < sources.length ? indexed : found >= 0 ? found : 0;
  if (mode === 'fixed') return queueTrackForSource(queue.tracks, sources[current]) ?? null;
  for (let step = 1; step <= sources.length; step++) {
    const index = current + direction * step;
    if (mode === 'order' && (index < 0 || index >= sources.length)) return null;
    const source = sources[(index % sources.length + sources.length) % sources.length];
    const track = queueTrackForSource(queue.tracks, source);
    if (track) return track;
  }
  return null;
}

export async function navigateQueue(queue: PlaybackQueueSnapshot | null, direction: 1 | -1,
  mode: string | undefined, operation: () => Promise<PlaybackQueueSnapshot>) {
  const track = navigationTrack(queue, direction, mode);
  if (!track?.sourceProviderId || !track.sourceId) {
    clearPreparingPlayback();
    return operation();
  }
  beginPreparingPlayback(track);
  return operation();
}
