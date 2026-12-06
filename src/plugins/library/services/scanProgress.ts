import type { CoreLibrary, LibraryScanProgress } from '../../../../packages/plugin-contracts/src/library';

interface Listener {
  progress: (value: LibraryScanProgress) => void;
  closed?: (error: unknown) => void;
}

interface Connection {
  listeners: Set<Listener>;
  ready: Promise<() => void>;
}

export function createScanProgressSubscription(backend: Pick<CoreLibrary, 'onScanProgress'>) {
  let connection: Connection | undefined;
  let disposed = false;

  function close(current: Connection, error: unknown) {
    if (connection !== current) return;
    connection = undefined;
    for (const listener of current.listeners) {
      try { listener.closed?.(error); }
      catch (cause) { console.warn('[Library] Scan progress listener failed', cause); }
    }
    current.listeners.clear();
  }

  return {
    async subscribe(progress: Listener['progress'], closed?: Listener['closed']) {
      if (disposed) throw new Error('Scan progress subscription has stopped');
      if (!connection) {
        const current: Connection = {
          listeners: new Set(),
          ready: Promise.resolve().then(() => backend.onScanProgress(value => {
            if (connection !== current) return;
            for (const listener of [...current.listeners]) {
              if (!current.listeners.has(listener)) continue;
              try { listener.progress(value); }
              catch (cause) { console.warn('[Library] Scan progress listener failed', cause); }
            }
          }, error => close(current, error))),
        };
        connection = current;
        void current.ready.catch(error => close(current, error));
      }
      const current = connection;
      const listener = { progress, closed };
      current.listeners.add(listener);
      await current.ready;
      if (connection !== current) throw new Error('Scan progress subscription closed');
      return () => { current.listeners.delete(listener); };
    },
    dispose() {
      disposed = true;
      const current = connection;
      if (!current) return;
      close(current, new Error('Scan progress subscription has stopped'));
      void current.ready.then(stop => stop()).catch(() => {});
    },
  };
}
