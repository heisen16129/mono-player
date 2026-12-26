import type { HostInstance } from './background';

export function createRuntimeInstances() {
  let instances: HostInstance[] = [];
  let serialized = '[]';
  let read: (() => Promise<HostInstance[]>) | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let pending = false;
  let dirty = false;
  const listeners = new Set<() => void>();

  function refresh() {
    dirty = true;
    clearTimeout(timer);
    if (read && !pending) timer = setTimeout(load, 50);
  }
  async function load() {
    const current = read;
    if (!current) return;
    dirty = false;
    pending = true;
    try {
      const next = await current();
      if (read !== current) return;
      const nextSerialized = JSON.stringify(next);
      if (serialized !== nextSerialized) {
        instances = next;
        serialized = nextSerialized;
        for (const notify of [...listeners]) notify();
      }
    } catch (error) {
      if (read === current) console.warn('Plugin runtime instances could not be refreshed', error);
    } finally {
      pending = false;
      if (dirty) refresh();
    }
  }

  return {
    getSnapshot: () => instances,
    subscribe(notify: () => void) {
      listeners.add(notify);
      return () => { listeners.delete(notify); };
    },
    connect(request: () => Promise<HostInstance[]>) {
      read = request;
      refresh();
      return () => {
        if (read !== request) return;
        read = undefined;
        clearTimeout(timer);
      };
    },
    refresh,
  };
}

declare module '@deepseek-ai/cordis/lib/types/context' {
  interface Context {
    'mono.runtime-instances': ReturnType<typeof createRuntimeInstances>;
  }
}
