import type { PlaybackBarContext, PlaybackBarPresentation, PlaybackBarSnapshot } from '../../../packages/plugin-contracts/src/playback-bar';

export function createPlaybackBarPresentation(): PlaybackBarPresentation & { dispose(): void } {
  let active = true;
  let snapshot: PlaybackBarSnapshot = Object.freeze({ manuallyHidden: false, hidden: false });
  const listeners = new Set<() => void>();
  return {
    getSnapshot: () => snapshot,
    subscribe(listener) {
      if (!active) throw new Error('Playback bar presentation has stopped');
      listeners.add(listener); return () => { listeners.delete(listener); };
    },
    updateContext(context: PlaybackBarContext) {
      if (!active) throw new Error('Playback bar presentation has stopped');
      const manuallyHidden = context.displayMode === 'hidden';
      const hidden = context.lyricsOpen && (context.rendererOwnsSurface || manuallyHidden);
      if (snapshot.manuallyHidden === manuallyHidden && snapshot.hidden === hidden) return;
      snapshot = Object.freeze({ manuallyHidden, hidden });
      for (const listener of [...listeners]) listener();
    },
    dispose() { active = false; listeners.clear(); },
  };
}
