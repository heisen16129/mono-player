import type { CoreSources } from '../../../packages/plugin-contracts/src/sources';
import type { SourceCatalog } from './types';

export function createSourceCatalog(backend: CoreSources) {
  let snapshot: SourceCatalog = { music: [], lyrics: [] }, active = true;
  const revisions = { music: 0, lyrics: 0 };
  const listeners = new Set<() => void>();
  const listSources: CoreSources['listSources'] = async input => {
    const { capability } = input;
    if (capability === 'covers') return backend.listSources(input);
    const request = ++revisions[capability];
    const providers = await backend.listSources(input);
    if (active && request === revisions[capability]) {
      snapshot = { ...snapshot, [capability]: providers };
      for (const listener of listeners) listener();
    }
    return providers;
  };
  return {
    controller: {
      getSnapshot: () => snapshot,
      subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    },
    listSources,
    dispose() { active = false; listeners.clear(); },
  };
}
