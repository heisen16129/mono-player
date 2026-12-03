export interface SnapshotState<T> {
  getSnapshot(): T;
  subscribe(listener: () => void): () => void;
  refresh(): Promise<T>;
}

// Serialize reads and mutations so a delayed read cannot overwrite a newer write.
export function createSnapshotState<T>(initial: T, read: () => Promise<T>) {
  let active = true, snapshot = initial;
  let pending: Promise<unknown> = Promise.resolve();
  const listeners = new Set<() => void>();
  function update(operation: () => Promise<T>): Promise<T> {
    const next = pending.catch(() => {}).then(async () => {
      if (!active) throw new Error('Snapshot state has stopped');
      const value = await operation();
      if (!active) throw new Error('Snapshot state has stopped');
      snapshot = value;
      for (const listener of [...listeners]) listener();
      return value;
    });
    pending = next.catch(() => {});
    return next;
  }
  const controller: SnapshotState<T> = {
    getSnapshot: () => snapshot,
    subscribe(listener) {
      if (!active) throw new Error('Snapshot state has stopped');
      listeners.add(listener); return () => { listeners.delete(listener); };
    },
    refresh: () => update(read),
  };
  return { controller, update, dispose() { active = false; listeners.clear(); } };
}
