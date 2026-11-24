/** JSON-only storage, always scoped by the authenticated host identity. */
export type StoredJson = null | boolean | number | string | StoredJson[] | { [key: string]: StoredJson };
export interface StoredRecord<T = StoredJson> { key: string; value: T; revision: number; updatedAt: number }
export interface StorageWriteOptions { expectedRevision?: number | null }
export interface StoragePage<T = StoredJson> { records: StoredRecord<T>[]; nextCursor: string | null }
export interface StorageChange { key: string; revision: number; kind: 'set' | 'delete' }
export interface StorageChanges { changes: StorageChange[]; cursor: number; reset: boolean }
export interface StorageCollection {
  get<T = StoredJson>(key: string): Promise<StoredRecord<T> | null>;
  set<T extends StoredJson>(key: string, value: T, options?: StorageWriteOptions): Promise<StoredRecord<T>>;
  delete(key: string, options?: StorageWriteOptions): Promise<{ removed: boolean }>;
  list<T = StoredJson>(options?: { cursor?: string; limit?: number }): Promise<StoragePage<T>>;
  /** Baseline is established before resolving; read current state after awaiting. */
  subscribe(listener: (batch: StorageChanges) => void | Promise<void>): Promise<() => void>;
}
export interface PluginStorage { collection(name: string): StorageCollection }

export interface StorageOwner {
  /** Host-bound frontend identity, used by browser-local backends. */
  pluginId?: string;
  active(): boolean;
  effect(cleanup: () => void): () => void;
  interval(callback: () => void): () => void;
  report(error: unknown): void;
  onBackendClose?(): void;
}
export type StorageTransport = (method: string, params: unknown) => Promise<unknown>;
export interface StorageBackend { connect(request: StorageTransport, owner: StorageOwner): PluginStorage }
export interface StorageRegistry {
  registerBackend(name: string, backend: StorageBackend): () => void;
  connectBackend(name: string, request: StorageTransport, owner: StorageOwner): PluginStorage;
  mountForm(name: string, form: unknown): () => void;
  form(name: string): unknown;
}
export interface StorageRouting { defaultBackend: 'sqlite' | 'json' | 'memory' | 'local'; domains?: Readonly<Record<string, 'sqlite' | 'json' | 'memory' | 'local'>> }
