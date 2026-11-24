import type { StorageBackend } from '../../../packages/plugin-contracts/src/storage-kv';
import { createStorageClient } from '../storage/client';
import { operate } from './records';

/** Browser-owned persistence. No native request or caller-supplied namespace. */
export function createLocalStorageBackend(): StorageBackend {
  return { connect(_request, owner) {
    const pluginId = owner.pluginId;
    if (!pluginId || !/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$/.test(pluginId)) throw new Error('Local Storage plugin identity is unavailable');
    const key = `mono.storage-local.v1:${pluginId}`;
    return createStorageClient(async (method, params) => {
      if (!navigator.locks) throw new Error('Local Storage backend requires Web Locks');
      return navigator.locks.request(key, () => {
        if (!owner.active()) throw new Error('Local Storage owner stopped');
        const raw = localStorage.getItem(key);
        const result = operate(raw, method, params);
        // setItem is atomic: failed publication leaves the previous document intact.
        if (result.document !== undefined) localStorage.setItem(key, result.document);
        return result.value;
      });
    }, owner);
  } };
}
