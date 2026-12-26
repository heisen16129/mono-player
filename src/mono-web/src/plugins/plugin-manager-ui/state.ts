import type { HostPackage } from '../../plugin-host/package-management/packages';
import type { HostInstance } from '../../plugin-host/runtime-management/background';

interface PluginManagerData { packages: HostPackage[]; instances: HostInstance[] }
export interface PluginManagerSnapshot extends PluginManagerData {
  loaded: boolean;
  loading: boolean;
  error: unknown;
}
export interface PluginManagerState {
  getSnapshot(): PluginManagerSnapshot;
  subscribe(listener: () => void): () => void;
  refresh(): Promise<void>;
}

export function createPluginManagerState(read: () => Promise<PluginManagerData>): PluginManagerState & { dispose(): void } {
  let active = true, refreshAgain = false;
  let snapshot: PluginManagerSnapshot = { packages: [], instances: [], loaded: false, loading: false, error: null };
  let pending: Promise<void> | undefined;
  const listeners = new Set<() => void>();
  function publish(patch: Partial<PluginManagerSnapshot>) {
    if (!active) return;
    snapshot = { ...snapshot, ...patch };
    for (const listener of [...listeners]) listener();
  }
  return {
    getSnapshot: () => snapshot,
    subscribe(listener) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    refresh() {
      if (!active) return Promise.reject(new Error('Plugin manager state has stopped'));
      refreshAgain = true;
      if (pending) return pending;
      pending = Promise.resolve().then(async () => {
        do {
          refreshAgain = false;
          if (!active) return;
          const result = await read();
          publish({ ...result, loaded: true, error: null });
        } while (active && refreshAgain);
      }).catch(error => { publish({ error }); throw error; })
        .finally(() => { pending = undefined; publish({ loading: false }); });
      publish({ loading: true, error: null });
      return pending;
    },
    dispose() { active = false; listeners.clear(); },
  };
}
