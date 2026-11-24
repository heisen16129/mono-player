import type { StoredJson } from './storage-kv';
export interface DomainSchema<T> { parse(value: unknown): T }
export interface DomainTableSpec<T = unknown> { readonly schema: DomainSchema<T> }
export interface DomainSpec { readonly name: string; readonly version: number; readonly tables: Readonly<Record<string, DomainTableSpec>> }
export type DomainValue<T> = T extends DomainTableSpec<infer V> ? V : never;
export interface DomainTable<T> {
  get(key: string): Promise<T | undefined>;
  put(key: string, value: T): Promise<void>;
  update(key: string, transform: (current: T) => T): Promise<T>;
  delete(key: string): Promise<boolean>;
  list(options?: { cursor?: string; limit?: number }): Promise<{ entries: { key: string; value: T }[]; nextCursor: string | null }>;
}
export type DomainChange = { domain: string; table: string; key: string } & ({ operation: 'put'; value: StoredJson } | { operation: 'deleted' });
export interface Domain<S extends DomainSpec = DomainSpec> {
  readonly name: string;
  table<N extends keyof S['tables'] & string>(name: N): DomainTable<DomainValue<S['tables'][N]>>;
  subscribe(listener: (change: DomainChange) => void | Promise<void>): () => void;
  close(): Promise<void>;
}
export interface StorageDomain { open<S extends DomainSpec>(spec: S): Promise<Domain<S>> }

export interface DomainRecordRef { domain: string; version: number; table: string; key: string; backend?: 'sqlite' | 'json' | 'memory' }
export type DomainRecordEntry<T = unknown> = { found: false; value: null } | { found: true; value: T };
