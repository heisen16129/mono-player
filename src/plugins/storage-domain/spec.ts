import type { DomainSpec, DomainSchema, DomainTableSpec } from '../../../packages/plugin-contracts/src/storage-domain';
import type { StoredJson } from '../../../packages/plugin-contracts/src/storage-kv';
export class DomainError extends Error {
  constructor(readonly code: string, message: string, options?: ErrorOptions) { super(message, options); this.name = 'DomainError'; }
}
export function domainTable<T>(schema: DomainSchema<T>): DomainTableSpec<T> {
  if (!schema || typeof schema.parse !== 'function') throw new DomainError('invalid-spec', 'A record parser is required');
  return Object.freeze({ schema });
}
export function defineDomain<const S extends DomainSpec>(spec: S): S {
  if (!spec || Object.keys(spec).some(key => !['name', 'version', 'tables'].includes(key))) throw new DomainError('invalid-spec', 'Unsupported domain declaration');
  if (!/^[a-zA-Z][a-zA-Z0-9_-]{0,31}$/.test(spec.name) || !Number.isSafeInteger(spec.version) || spec.version < 0) throw new DomainError('invalid-spec', 'Invalid domain name or version');
  if (!spec.tables || !Object.keys(spec.tables).length) throw new DomainError('invalid-spec', 'Domain tables are required');
  const tables: Record<string, DomainTableSpec> = Object.create(null);
  for (const [name, table] of Object.entries(spec.tables)) {
    if (!/^[a-zA-Z][a-zA-Z0-9_-]{0,23}$/.test(name) || !table || typeof table.schema?.parse !== 'function') throw new DomainError('invalid-spec', 'Invalid domain table');
    tables[name] = Object.freeze({ schema: table.schema });
  }
  return Object.freeze({ ...spec, tables: Object.freeze(tables) }) as S;
}
/** Round-trip a strict JSON value; schema outputs may not smuggle functions or dates. */
export function jsonSnapshot(value: unknown): StoredJson {
  const seen = new Set<object>();
  const visit = (value: unknown): StoredJson => {
    if (value === null || typeof value === 'string' || typeof value === 'boolean') return value;
    if (typeof value === 'number' && Number.isFinite(value)) return value;
    if (!value || typeof value !== 'object' || seen.has(value)) throw new DomainError('invalid-record', 'Records must be acyclic JSON');
    seen.add(value);
    try {
      if (Array.isArray(value)) return Array.from(value, visit);
      if (![Object.prototype, null].includes(Object.getPrototypeOf(value))) throw new DomainError('invalid-record', 'Records must be plain JSON');
      const result: Record<string, StoredJson> = Object.create(null);
      for (const [key, item] of Object.entries(value)) result[key] = visit(item);
      return result;
    } finally { seen.delete(value); }
  };
  return visit(value);
}
export function parseRecord(schema: DomainSchema<unknown>, value: unknown): StoredJson {
  try { return jsonSnapshot(schema.parse(value)); }
  catch (error) { if (error instanceof DomainError) throw error; throw new DomainError('invalid-record', 'Record does not match the domain schema', { cause: error }); }
}
