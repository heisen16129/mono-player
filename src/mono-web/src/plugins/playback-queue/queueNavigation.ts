import type { PlaybackQueueSnapshot } from '../../../contracts/src/playback';
import type { Track } from '../../types/music';
import { normalizePath } from '../../utils/path';
import { beginPreparingPlayback } from '../playback/preparing';
import { normalizedQueueSourceKey, queueTrackForSource } from '../playback/utils/queueSource';

function navigationTrack(queue: PlaybackQueueSnapshot | null, direction: 1 | -1, findLibraryTrack: (id: number) => Track | undefined) {
  if (!queue?.sources.length) return null;
  const sources = queue.sources;
  const indexed = queue.currentIndex;
  const found = queue.currentSource ? sources.indexOf(queue.currentSource) : -1;
  const current = indexed != null && indexed >= 0 && indexed < sources.length ? indexed : found >= 0 ? found : 0;
  if (queue.playbackMode === 'fixed') return queueTrackForSource(queue.tracks, sources[current], findLibraryTrack) ?? null;
  const sourceAtStep = (step: number) => {
    const index = current + direction * step;
    return sources[(index % sources.length + sources.length) % sources.length];
  };
  const next = queueTrackForSource(queue.tracks, sourceAtStep(1), findLibraryTrack);
  if (next) return next;

  const knownSources = new Map<string, Track>();
  for (const entry of queue.tracks) {
    const track = typeof entry === 'number' ? findLibraryTrack(entry) : entry;
    if (!track) continue;
    for (const key of [normalizedQueueSourceKey(track), normalizePath(track.path)]) {
      if (!knownSources.has(key)) knownSources.set(key, track);
    }
  }
  for (let step = 2; step <= sources.length; step++) {
    const track = knownSources.get(normalizePath(sourceAtStep(step)));
    if (track) return track;
  }
  return null;
}

export async function navigateQueue(queue: PlaybackQueueSnapshot | null, direction: 1 | -1,
  findLibraryTrack: (id: number) => Track | undefined,
  operation: () => Promise<void>) {
  const finishPreparing=beginPreparingPlayback(navigationTrack(queue, direction, findLibraryTrack));
  try { await operation(); } finally { finishPreparing(); }
}
