import { queueSourceKey } from '../playback/utils/queueSource';
import { dedupeTracksByPath } from './store/pathNormalizers';
import type { TrackUpdate } from '../../types/trackUpdate';
import { applyTrackUpdate } from '../track-info/utils/trackUpdate';
import type { CoreLibrary } from '../../../packages/plugin-contracts/src/library';
import type { LibrarySnapshot } from './types';
import { createSnapshotState } from '../../plugin-host/state/snapshot';
import { artistNames } from '../../utils/artist';

export function createLibraryState(backend: CoreLibrary) {
  const patches = new Map<string, Partial<LibrarySnapshot['tracks'][number]>>();
  const normalize = (tracks: LibrarySnapshot['tracks']) => dedupeTracksByPath(tracks.map(track => ({ ...track, artist: artistNames(track.artist), ...patches.get(queueSourceKey(track)) })));
  const state = createSnapshotState<LibrarySnapshot>({ tracks: [], latest: [], recent: [], directories: [] }, async () => {
    const [tracks, latest, recent, directories] = await Promise.all([backend.list(), backend.latest(), backend.recent(), backend.directories()]);
    return { tracks: normalize(tracks), latest: normalize(latest), recent: normalize(recent), directories };
  });
  let active = true;
  const stops: Array<() => void> = [];
  const refresh = () => { void state.controller.refresh().catch(error => { if (active) console.warn('[Library]', error); }); };
  return { ...state,
    patch(update: TrackUpdate, source: string) {
      void state.update(async () => {
        const snapshot = state.controller.getSnapshot();
        const remember = (track: LibrarySnapshot['tracks'][number]) => {
          const next = applyTrackUpdate(track, update);
          if (update.track && next !== track) patches.set(queueSourceKey(track), { ...patches.get(queueSourceKey(track)), ...update.patch });
          return next;
        };
        if (update.track) remember(update.track);
        const patch = (tracks: LibrarySnapshot['tracks']) => tracks.map(remember);
        const next = { ...snapshot, tracks: patch(snapshot.tracks), latest: patch(snapshot.latest), recent: patch(snapshot.recent) };
        console.info('[library-statistics] track patch', { source, trackId: update.track?.id ?? update.id,
          fields: Object.keys(update.patch), changedTracks: next.tracks.filter((track, index) => track !== snapshot.tracks[index]).length });
        return next;
      }).catch(error => { if (active) console.warn('[Library] track update failed', error); });
    },
    async initialize() {
      for (const topic of ['changed', 'recentChanged'] as const) {
        const stop = await backend.on(topic, topic === 'changed' ? () => {
          console.info('[library-statistics] library event', { topic });
          refresh();
        } : () => {
          console.info('[library-statistics] library event', { topic });
          void state.update(async () => ({ ...state.controller.getSnapshot(), recent: normalize(await backend.recent()) })).catch(error => { if (active) console.warn('[Library] recent tracks failed', error); });
        });
        if (!active) { stop(); return; }
        stops.push(stop);
      }
      await state.controller.refresh();
    },
    dispose() { active = false; patches.clear(); state.dispose(); for (const stop of stops.splice(0)) stop(); },
  };
}
