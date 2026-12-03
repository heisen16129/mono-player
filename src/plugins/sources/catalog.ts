import type { CoreSources } from '../../../packages/plugin-contracts/src/sources';
import type { SourceCatalog } from './types';

export function createSourceCatalog(backend: CoreSources) {
  let snapshot: SourceCatalog = { music: [], lyrics: [] }, revision = 0, active = true;
  const listeners = new Set<() => void>();
  return {
    controller: {
      getSnapshot: () => snapshot,
      subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    },
    async refresh() {
      const request = ++revision;
      const [music, lyrics] = await Promise.all([
        backend.listSources({ capability: 'music' }).catch(() => []),
        backend.listSources({ capability: 'lyrics' }).catch(() => []),
      ]);
      if (!active || request !== revision) return;
      snapshot = { music, lyrics };
      for (const listener of listeners) listener();
    },
    dispose() { active = false; revision++; listeners.clear(); },
  };
}
