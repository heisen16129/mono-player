import type { TrackUpdate } from '../types/trackUpdate';
export function createTrackUpdates() {
  let active = true;
  const listeners = new Set<(update: TrackUpdate) => void>();
  return {
    subscribe(listener: (update: TrackUpdate) => void) {
      if (!active) throw new Error('Track updates have stopped');
      listeners.add(listener); return () => { listeners.delete(listener); };
    },
    publish(update: TrackUpdate) { if (active) for (const listener of [...listeners]) listener(update); },
    dispose() { active = false; listeners.clear(); },
  };
}
