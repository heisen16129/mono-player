import type { Domain, DomainChange, DomainSpec, DomainTable, DomainValue } from '../../../packages/plugin-contracts/src/storage-domain';
import type { PluginStorage, StorageCollection, StorageOwner, StoredRecord } from '../../../packages/plugin-contracts/src/storage-kv';
import { defineDomain, DomainError, parseRecord, jsonSnapshot } from './spec';

export interface DomainEnvironment {
  scope: object;
  owner: StorageOwner;
  connect(onClose: () => void, owner: StorageOwner): PluginStorage;
}
export function createDomainRegistry() {
  const scopes = new Map<object, Map<string, () => Promise<void>>>();
  let active = true;
  async function open<S extends DomainSpec>(input: S, env: DomainEnvironment): Promise<Domain<S>> {
    const spec = defineDomain(input);
    if (!active || !env.owner.active()) throw new DomainError('closed', 'Domain provider stopped');
    const names = scopes.get(env.scope) ?? new Map<string, () => Promise<void>>();
    if (names.has(spec.name)) throw new DomainError('already-open', 'Domain is already open or closing');
    scopes.set(env.scope, names);
    let closed = false, closing: Promise<void> | undefined, opening: Promise<void> = Promise.resolve(), tail: Promise<unknown> = Promise.resolve();
    let releaseOwner: (() => void) | undefined;
    const resources = new Set<() => void>();
    const listeners = new Set<(change: DomainChange) => void | Promise<void>>();
    function close(): Promise<void> {
      if (closing) return closing;
      closed = true;
      closing = Promise.all([opening.catch(() => {}), tail]).then(() => {
        listeners.clear(); for (const stop of [...resources]) stop(); releaseOwner?.();
        if (names.get(spec.name) === close) names.delete(spec.name);
        if (!names.size && scopes.get(env.scope) === names) scopes.delete(env.scope);
      });
      return closing;
    }
    names.set(spec.name, close);
    const assertLive = () => { if (closed || !active || !env.owner.active()) throw new DomainError('closed', 'Domain is closed'); };
    const queue = <T>(run: () => Promise<T>): Promise<T> => {
      try { assertLive(); } catch (error) { return Promise.reject(error); }
      const result = tail.then(run); tail = result.catch(() => {}); return result;
    };
    const emit = (change: DomainChange) => {
      if (!env.owner.active()) return;
      for (const listener of [...listeners]) {
        try { void Promise.resolve(listener(jsonSnapshot(change) as DomainChange)).catch(env.owner.report); }
        catch (error) { env.owner.report(error); }
      }
    };
    try {
      releaseOwner = env.owner.effect(() => { void close(); });
      const owned: StorageOwner = { ...env.owner, effect(cleanup) {
        const release = env.owner.effect(() => { resources.delete(stop); cleanup(); });
        const stop = () => release(); resources.add(stop); return stop;
      } };
      const storage = env.connect(() => { void close(); }, owned);
      const metadata = storage.collection(`dm.${spec.name}`);
      const tables = new Map<string, { collection: StorageCollection; handle: DomainTable<unknown> }>();
      async function checkVersion(materialize: boolean) {
        const record = await metadata.get('format');
        if (record) {
          if (!record.value || typeof record.value !== 'object' || Array.isArray(record.value) || record.value.version !== spec.version) throw new DomainError('version-mismatch', 'Stored domain format does not match its declaration');
        } else if (materialize) {
          await metadata.set('format', { version: spec.version }, { expectedRevision: null });
        }
      }
      for (const [tableName, tableSpec] of Object.entries(spec.tables)) {
        const collection = storage.collection(`dt.${spec.name.length}.${spec.name}.${tableName}`);
        const unwrap = (record: StoredRecord | null): unknown => {
          if (!record) return undefined;
          const envelope = record.value;
          if (!envelope || typeof envelope !== 'object' || Array.isArray(envelope) || envelope.version !== spec.version) throw new DomainError('version-mismatch', 'Record format does not match the domain');
          return parseRecord(tableSpec.schema, envelope.value);
        };
        const put = async (key: string, value: unknown, revision?: number) => {
          const parsed = parseRecord(tableSpec.schema, value);
          await checkVersion(true);
          await collection.set(key, { version: spec.version, value: parsed }, revision === undefined ? undefined : { expectedRevision: revision });
          emit({ domain: spec.name, table: tableName, key, operation: 'put', value: parsed });
          return parsed;
        };
        const handle: DomainTable<unknown> = {
          async get(key) { assertLive(); const value = unwrap(await collection.get(key)); assertLive(); return value; },
          put: (key, value) => queue(async () => { await put(key, value); }),
          update: (key, transform) => queue(async () => {
            const current = await collection.get(key);
            if (!current) throw new DomainError('missing-key', 'Cannot update a missing key');
            const value = transform(unwrap(current));
            return put(key, value, current.revision);
          }),
          delete: key => queue(async () => {
            await checkVersion(false);
            const current = await collection.get(key); if (!current) return false;
            unwrap(current);
            const result = await collection.delete(key, { expectedRevision: current.revision });
            if (result.removed) emit({ domain: spec.name, table: tableName, key, operation: 'deleted' });
            return result.removed;
          }),
          async list(options) {
            assertLive(); const page = await collection.list(options); assertLive();
            return { entries: page.records.map(record => ({ key: record.key, value: unwrap(record) })), nextCursor: page.nextCursor };
          },
        };
        tables.set(tableName, { collection, handle });
      }
      opening = (async () => {
        await checkVersion(false);
        for (const [name, { collection }] of tables) {
          let cursor: string | undefined;
          do {
            const page = await collection.list({ cursor });
            for (const record of page.records) {
              const value = record.value;
              if (!value || typeof value !== 'object' || Array.isArray(value) || value.version !== spec.version) throw new DomainError('version-mismatch', 'Stored record version does not match');
              parseRecord(spec.tables[name].schema, value.value);
            }
            cursor = page.nextCursor ?? undefined;
          } while (cursor);
        }
      })();
      await opening; assertLive();
      return {
        name: spec.name,
        table(name) { assertLive(); const table = tables.get(name); if (!table) throw new DomainError('unknown-table', 'Table was not declared'); return table.handle as DomainTable<DomainValue<S['tables'][typeof name]>>; },
        subscribe(listener) { assertLive(); listeners.add(listener); return () => { listeners.delete(listener); }; },
        close,
      };
    } catch (error) { await close(); throw error; }
  }
  return {
    open,
    async dispose() { active = false; await Promise.all([...scopes.values()].flatMap(names => [...names.values()].map(close => close()))); },
  };
}
