import type { PlaybackQueueContext, PlaybackQueueService, PlaybackQueueViewSnapshot } from '../../../packages/plugin-contracts/src/playback-queue';
import type { LibraryTrack } from '../../../packages/plugin-contracts/src/library';

export function createPlaybackQueueService(locate: () => Promise<void>, report: (error: unknown) => void): PlaybackQueueService & { dispose(): void } {
  let active = true, generation = 0;
  let state: PlaybackQueueViewSnapshot = Object.freeze({ isOpen: false, context: null });
  let play: ((track: LibraryTrack) => void | Promise<void>) | undefined;
  const listeners = new Set<() => void>();
  function publish(patch: Partial<PlaybackQueueViewSnapshot>) {
    if (!active) return;
    state = Object.freeze({ ...state, ...patch });
    for (const listener of [...listeners]) listener();
  }
  return {
    getSnapshot: () => state,
    subscribe(listener) { if (!active) throw new Error('Playback queue service has stopped'); listeners.add(listener); return () => { listeners.delete(listener); }; },
    toggle() { if (active && state.context) publish({ isOpen: !state.isOpen }); },
    close() { if (active && state.isOpen) publish({ isOpen: false }); },
    async locate() { if (active && state.isOpen) await locate(); },
    async play(track) {
      if (!active || !play || !track.path) return;
      const current = state.context?.queueTracks.find(item => item.id === track.id && item.path === track.path);
      if (!current) return;
      const owner = generation;
      try { await play(current); } catch (error) { if (active && generation === owner) report(error); }
    },
    connect(handler) {
      if (!active) throw new Error('Playback queue service has stopped');
      const owner = ++generation; play = handler; publish({ context: null, isOpen: false });
      return {
        update(context: PlaybackQueueContext) {
          if (active && generation === owner) publish({ context: Object.freeze({ ...context, queueTracks: Object.freeze([...context.queueTracks]) }) });
        },
        dispose() { if (active && generation === owner) { generation++; play = undefined; publish({ context: null, isOpen: false }); } },
      };
    },
    dispose() { if (!active) return; active = false; generation++; play = undefined; listeners.clear(); state = Object.freeze({ isOpen: false, context: null }); },
  };
}
