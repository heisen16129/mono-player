import type { PlaybackAdvanced } from '../../../packages/plugin-contracts/src/playback-events';
import type { TrackUpdate } from '../../types/trackUpdate';
import { applyTrackUpdate } from '../track-info/utils/trackUpdate';
import type { CorePlayback, PlaybackQueueSnapshot, PlaybackQueueEntry } from '../../../packages/plugin-contracts/src/playback';
import type { Track } from '../../types/music';
import { isSameQueueSource, queueSourceKey } from './utils/queueSource';
import { isTrackOriginalResource } from '../../platform/resources';

export interface CurrentPlaybackSnapshot { readonly track: Track | null; readonly position: number; readonly queue: PlaybackQueueSnapshot | null }
export interface CurrentPlaybackController {
  getSnapshot(): CurrentPlaybackSnapshot;
  subscribe(listener: () => void): () => void;
}
export function createCurrentPlayback(backend: Pick<CorePlayback, 'on'>) {
  let active = true, revision = 0, currentRevision = 0;
  let tracks: PlaybackQueueEntry[] = [];
  const patches = new Map<string, Partial<Track>>();
  const merge = (track: Track) => {
    const patch = patches.get(queueSourceKey(track));
    if (!patch) return track;
    return { ...track, ...patch, ...(isTrackOriginalResource(track.artwork) ? { artwork: track.artwork } : {}) };
  };
  let queueSnapshot: PlaybackQueueSnapshot | null = null;
  let snapshot: CurrentPlaybackSnapshot = Object.freeze({ track: null, position: 0, queue: null });
  const listeners = new Set<() => void>(), stops: Array<() => void> = [];
  function publish(track: Track | null, position: number, preserveLyrics = true) {
    if (!active) return;
    const previous = snapshot.track;
    const preserved = preserveLyrics && track && previous && isSameQueueSource(track, previous) ? {
      ...track, lyrics: track.lyrics ?? previous.lyrics ?? null,
      associatedLyrics: track.associatedLyrics ?? previous.associatedLyrics ?? null,
      associatedArtwork: track.associatedArtwork ?? previous.associatedArtwork ?? null,
    } : track;
    const next = preserved ? merge(preserved) : null;
    snapshot = Object.freeze({ track: next, position: Math.max(0, position), queue: queueSnapshot });
    revision++;
    for (const listener of [...listeners]) listener();
  }
  function receiveQueue(queue: PlaybackQueueSnapshot) {
    if (!active) return;
    tracks = patches.size ? queue.tracks.map(entry => typeof entry === 'number' ? entry : merge(entry)) : queue.tracks;
    queueSnapshot = { ...queue, tracks };
    if (snapshot.track) {
      const key = queueSourceKey(snapshot.track), index = queue.sources.indexOf(key);
      queueSnapshot = { ...queueSnapshot, currentSource: key, currentIndex: index >= 0 ? index : null };
    }
    publish(snapshot.track, snapshot.position);
  }
  function receiveCurrent(event: PlaybackAdvanced | null) {
    if (!active) return;
    currentRevision++;
    if (queueSnapshot && event) {
      const key = event.track ? queueSourceKey(event.track) : event.source;
      const index = queueSnapshot.sources.indexOf(key);
      queueSnapshot = { ...queueSnapshot, currentSource: key, currentIndex: index >= 0 ? index : null };
    }
    publish(event?.track ?? null, event?.position ?? 0);
  }
  async function initialize() {
    const stopAdvanced = await backend.on('advanced', receiveCurrent);
    if (!active) { stopAdvanced(); return; }
    stops.push(stopAdvanced);
  }

  return {
    controller: { getSnapshot: () => snapshot, subscribe(listener: () => void) {
      if (!active) throw new Error('Current playback has stopped');
      listeners.add(listener); return () => { listeners.delete(listener); };
    } } satisfies CurrentPlaybackController,
    patch(update: TrackUpdate) {
      if (!active) return;
      const remember = (track: Track) => {
        const next = applyTrackUpdate(track, update);
        if (next !== track) patches.set(queueSourceKey(track), { ...patches.get(queueSourceKey(track)), ...update.patch });
        return next;
      };
      if (update.track) remember(update.track);
      tracks = tracks.map(entry => typeof entry === 'number' ? entry : remember(entry));
      if (queueSnapshot) queueSnapshot = { ...queueSnapshot, tracks };
      publish(snapshot.track ? applyTrackUpdate(snapshot.track, update) : null, snapshot.position, false);
    },
    getCurrentRevision: () => currentRevision,
    receiveCurrent,
    initialize, receiveQueue, getRevision: () => revision,
    dispose() { active = false; patches.clear(); tracks = []; for (const stop of stops.splice(0)) stop(); listeners.clear(); snapshot = Object.freeze({ track: null, position: 0, queue: null }); },
  };
}
