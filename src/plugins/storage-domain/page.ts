import type { PageClient } from '../connection/client';
import type { StorageDomain, DomainSpec } from '../../../packages/plugin-contracts/src/storage-domain';
import type { StorageOwner, StorageRouting } from '../../../packages/plugin-contracts/src/storage-kv';
import { createDomainRegistry } from './model';
import { createStorageClient } from '../storage/client';
export { defineDomain, domainTable, DomainError } from './spec';

interface Session { owner: StorageOwner; registry: ReturnType<typeof createDomainRegistry> }
const sessions = new WeakMap<PageClient, Session>();
/** Local data-form semantics over an authenticated page port; never direct file IO. */
export function createPluginStorageDomain(client: PageClient, routing: StorageRouting = { defaultBackend: 'sqlite' }): StorageDomain {
  let session = sessions.get(client);
  if (!session) {
    let active = true;
    const cleanups = new Set<() => void>(), registry = createDomainRegistry();
    const owner: StorageOwner = {
      active: () => active,
      effect(cleanup) { let live = true; const stop = () => { if (!live) return; live = false; cleanups.delete(stop); cleanup(); }; cleanups.add(stop); return stop; },
      interval(callback) { const timer = setInterval(callback, 1000); return () => clearInterval(timer); },
      report: error => console.warn('Storage domain listener failed', error),
    };
    session = { owner, registry }; sessions.set(client, session);
    client.onClose?.(() => { active = false; for (const stop of [...cleanups]) stop(); void registry.dispose(); });
  }
  const current = session, routes = { ...routing.domains }, backend = routing.defaultBackend;
  return {
    open<S extends DomainSpec>(spec: S) {
      const selected = Object.hasOwn(routes, spec.name) ? routes[spec.name] : backend;
      if (selected === 'local') return Promise.reject(new Error('Local Storage backend requires a trusted frontend plugin context'));
      return current.registry.open(spec, { scope: client, owner: current.owner, connect: (_onClose, owner) =>
        createStorageClient((method, params) => client.request(method, { ...params as object, backend: selected }), owner),
      });
    },
  };
}
