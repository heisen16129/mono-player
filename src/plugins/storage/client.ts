import type { PluginStorage, StorageCollection, StorageChanges, StorageWriteOptions, StoredRecord, StoredJson, StoragePage } from '../../../packages/plugin-contracts/src/storage-kv';

export interface StorageClientOwner {
  active(): boolean;
  effect(cleanup: () => void): () => void;
  interval(callback: () => void): () => void;
  report(error: unknown): void;
}

/** Transport receives no plugin identity; it is bound outside plugin code. */
export function createStorageClient(request: (method: string, params: unknown) => Promise<unknown>, owner: StorageClientOwner): PluginStorage {
  const assertActive = () => { if (!owner.active()) throw Object.assign(new Error('Storage owner stopped'), { code: 'PLUGIN_DISABLED' }); };
  return {
    collection(collection: string): StorageCollection {
      if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$/.test(collection)) throw new Error('Invalid storage collection');
      assertActive();
      const call = async (operation: string, params: object) => {
        assertActive();
        const result = await request(`storage.kv.${operation}`, { ...params, collection });
        assertActive(); return result;
      };
      const write = (key: string, options?: StorageWriteOptions) => ({ key, ...(options?.expectedRevision !== undefined ? { expectedRevision: options.expectedRevision } : {}) });
      return {
        get: <T = StoredJson>(key: string) => call('get', { key }) as Promise<StoredRecord<T> | null>,
        set: <T extends StoredJson>(key: string, value: T, options?: StorageWriteOptions) => call('set', { ...write(key, options), value }) as Promise<StoredRecord<T>>,
        delete: (key, options) => call('delete', write(key, options)) as ReturnType<StorageCollection['delete']>,
        list: <T = StoredJson>(options?: { cursor?: string; limit?: number }) => call('list', { ...options }) as Promise<StoragePage<T>>,
        async subscribe(listener) {
          let live = true, busy = false, cancel: (() => void) | undefined;
          const stop = owner.effect(() => { live = false; cancel?.(); });
          try {
            let cursor = (await call('changes', { since: null }) as StorageChanges).cursor;
            if (!live) return stop;
            cancel = owner.interval(() => {
              if (!live || busy) return;
              busy = true;
              void call('changes', { since: cursor }).then(async raw => {
                if (!live) return;
                const batch = raw as StorageChanges; cursor = batch.cursor;
                if (batch.reset || batch.changes.length) await listener(batch);
              }).catch(error => { if (live) { stop(); owner.report(error); } }).finally(() => { busy = false; });
            });
            return stop;
          } catch (error) { stop(); throw error; }
        },
      };
    },
  };
}
