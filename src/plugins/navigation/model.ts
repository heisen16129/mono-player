import { DEFAULT_NAVIGATION, type NavigationService, type NavigationSnapshot } from '../../../packages/plugin-contracts/src/navigation';

/** Framework-neutral navigation state owned by the navigation plugin instance. */
export function createNavigationService(libraryHome: NavigationService['libraryHome'], beginNavigation: () => void = () => {}, openPage: (key: string, params: import('../../../packages/plugin-contracts/src/ui-slots').SlotProps) => void = () => { throw new Error('Page navigation is unavailable'); }): NavigationService & { dispose(): void } {
  let snapshot = DEFAULT_NAVIGATION;
  let active = true;
  const mainViews = new Map<string, (params: import("../../../packages/plugin-contracts/src/ui-slots").SlotProps) => void>();
  const listeners = new Set<() => void>();
  function update(patch: Partial<NavigationSnapshot>) {
    if (!active) throw new Error('Navigation service has stopped');
    if (Object.entries(patch).every(([key, value]) => snapshot[key as keyof NavigationSnapshot] === value)) return;
    snapshot = Object.freeze({ ...snapshot, ...patch });
    for (const listener of [...listeners]) listener();
  }
  return {
    libraryHome,
    open(key, params = {}) { if (!active) throw new Error('Navigation service has stopped'); const handler = mainViews.get(key); if (handler) handler(params); else openPage(key, params); },
    registerMainView(key, open) {
      if (!active || mainViews.has(key)) throw new Error(`Cannot register main view: ${key}`);
      mainViews.set(key, open);
      return () => { if (mainViews.get(key) === open) mainViews.delete(key); };
    },
    getSnapshot: () => snapshot,
    subscribe(listener) {
      if (!active) throw new Error('Navigation service has stopped');
      listeners.add(listener); return () => { listeners.delete(listener); };
    },
    update(patch) {
      if (!active) throw new Error('Navigation service has stopped');
      if ('activeView' in patch) beginNavigation();
      update(patch);
    },
    selectArtist: name => update({ activeArtistName: name }),
    dispose() { active = false; mainViews.clear(); listeners.clear(); },
  };
}
