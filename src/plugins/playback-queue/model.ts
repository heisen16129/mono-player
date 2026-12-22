import type { PlaybackQueueContext, PlaybackQueueService, PlaybackQueueViewSnapshot } from '../../../packages/plugin-contracts/src/playback-queue';
import type { LibraryTrack } from '../../../packages/plugin-contracts/src/library';

export function createPlaybackQueueService(locate: () => Promise<void>, report: (error: unknown) => void, play: (track: LibraryTrack) => void | Promise<void>, playbackMode: PlaybackQueueService['mode'], switchTrack: (action: 'next' | 'previous') => Promise<void>): PlaybackQueueService & { updateContext(context: PlaybackQueueContext): void; dispose(): void } {
  let active = true, generation = 0;
  let state: PlaybackQueueViewSnapshot = Object.freeze({ isOpen: false, context: null });
  const listeners = new Set<() => void>();
  function publish(patch: Partial<PlaybackQueueViewSnapshot>) {
    if (!active) return;
    state = Object.freeze({ ...state, ...patch });
    for (const listener of [...listeners]) listener();
  }
  return {
    mode: {
      getSnapshot: () => active ? playbackMode.getSnapshot() : null,
      subscribe(listener) {
        if (!active) throw new Error('Playback queue service has stopped');
        return playbackMode.subscribe(listener);
      },
      async set(mode) {
        if (!active) throw new Error('Playback queue service has stopped');
        await playbackMode.set(mode);
      },
      async toggle() {
        if (!active) throw new Error('Playback queue service has stopped');
        await playbackMode.toggle();
      },
    },
    next: () => switchTrack('next'),
    previous: () => switchTrack('previous'),
    getSnapshot: () => state,
    subscribe(listener) { if (!active) throw new Error('Playback queue service has stopped'); listeners.add(listener); return () => { listeners.delete(listener); }; },
    toggle() { if (active && state.context) publish({ isOpen: !state.isOpen }); },
    close() { if (active && state.isOpen) publish({ isOpen: false }); },
    async locate() { if (active && state.isOpen) await locate(); },
    async play(track) {
      if (!active || !track.path) return;
      const current = state.context?.queueTracks.find(item => typeof item === 'number'
        ? item === track.id : item.id === track.id && item.path === track.path);
      if (current === undefined) return;
      const owner = generation;
      try { await play(typeof current === 'number' ? track : current); } catch (error) { if (active && generation === owner) report(error); }
    },
    updateContext(context: PlaybackQueueContext) {
      if (active) publish({ context: Object.freeze({ ...context }) });
    },
    dispose() { if (!active) return; active = false; generation++; listeners.clear(); state = Object.freeze({ isOpen: false, context: null }); },
  };
}
