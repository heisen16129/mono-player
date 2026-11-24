import type { DiscoverSearchService, DiscoverSearchState } from '../../../packages/plugin-contracts/src/discover-search';

export function createDiscoverSearchService<T>(): DiscoverSearchService<T> & { dispose(): void } {
  const empty = (revision = 0): DiscoverSearchState<T> => Object.freeze({ activeProviderId: null, isOpen: false, query: '', results: Object.freeze([]), error: null, revision });
  let snapshot = empty(), active = true;
  const listeners = new Set<() => void>();
  function assertActive() { if (!active) throw new Error('Discover search service has stopped'); }
  function publish(next: DiscoverSearchState<T>) { snapshot = Object.freeze(next); for (const listener of [...listeners]) listener(); }
  return {
    getSnapshot: () => snapshot,
    subscribe(listener) { assertActive(); listeners.add(listener); return () => { listeners.delete(listener); }; },
    update(value) {
      if (!active) return false;
      const changed = value.activeProviderId !== snapshot.activeProviderId || value.query !== snapshot.query || value.isOpen !== snapshot.isOpen;
      publish({ activeProviderId: value.activeProviderId, isOpen: value.isOpen, query: value.query,
        results: Object.freeze([...value.results]), error: changed ? null : snapshot.error, revision: snapshot.revision }); return true;
    },
    setError(error) {
      if (!active) return false;
      if (snapshot.error !== error) publish({ ...snapshot, error }); return true;
    },
    reset() { assertActive(); publish(empty(snapshot.revision + 1)); },
    dispose() { if (!active) return; active = false; listeners.clear(); snapshot = empty(snapshot.revision + 1); },
  };
}
