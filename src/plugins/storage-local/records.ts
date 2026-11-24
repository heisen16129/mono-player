import type { StoredJson, StoredRecord, StorageChange } from '../../../packages/plugin-contracts/src/storage-kv';
import { jsonSnapshot } from '../storage-domain/spec';

interface RecordEntry extends StoredRecord { collection: string }
interface Change extends StorageChange { collection: string }
interface Document { version: 1; revision: number; records: RecordEntry[]; changes: Change[] }
const size = (value: unknown) => new TextEncoder().encode(JSON.stringify(value)).length;
const fail = (code: string, message: string): never => { throw Object.assign(new Error(message), { code }); };
const validName = (value: unknown, max: number): value is string => typeof value === 'string' && value.length > 0 && value.length <= max && /^[a-zA-Z0-9._-]+$/.test(value);
const revision = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) >= 0;
function load(raw: string | null): Document {
  if (raw === null) return { version: 1, revision: 0, records: [], changes: [] };
  let doc: Document;
  try { doc = JSON.parse(raw); } catch { return fail('invalid-record', 'Invalid Local Storage document'); }
  if (!doc || doc.version !== 1 || !revision(doc.revision) || !Array.isArray(doc.records) || doc.records.length > 256 || !Array.isArray(doc.changes) || doc.changes.length !== Math.min(256, doc.revision)) return fail('invalid-record', 'Invalid Local Storage document');
  const names = new Set<string>();
  let total = 0;
  for (const record of doc.records) {
    if (!record || !validName(record.collection, 64) || !validName(record.key, 128) || !revision(record.revision) || record.revision < 1 || record.revision > doc.revision || !revision(record.updatedAt) || !Object.hasOwn(record, 'value')) return fail('invalid-record', 'Invalid Local Storage record');
    const name = `${record.collection}:${record.key}`;
    if (names.has(name)) return fail('invalid-record', 'Duplicate Local Storage record');
    names.add(name);
    const bytes = size(jsonSnapshot(record.value)); total += bytes;
    if (bytes > 16 * 1024 || total > 1024 * 1024) return fail('invalid-record', 'Local Storage record quota exceeded');
  }
  for (const [index, change] of doc.changes.entries()) {
    if (!change || !validName(change.collection, 64) || !validName(change.key, 128) || change.revision !== doc.revision - doc.changes.length + index + 1 || !['set', 'delete'].includes(change.kind)) return fail('invalid-record', 'Invalid Local Storage change journal');
  }
  return doc;
}
const snapshot = ({ collection: _collection, ...record }: RecordEntry): StoredRecord => record;

/** Pure record operations; persistence occurs only after this returns successfully. */
export function operate(raw: string | null, method: string, params: unknown): { value: unknown; document?: string } {
  const operation = method.startsWith('storage.kv.') ? method.slice('storage.kv.'.length) : '';
  const fields: Record<string, string[]> = {
    get: ['collection', 'key'], set: ['collection', 'key', 'value', 'expectedRevision'],
    delete: ['collection', 'key', 'expectedRevision'], list: ['collection', 'cursor', 'limit'], changes: ['collection', 'since'],
  };
  const allowed = Object.hasOwn(fields, operation) ? fields[operation] : undefined;
  if (!allowed || !params || typeof params !== 'object' || Array.isArray(params)) return fail('INVALID_INPUT', 'Invalid Local Storage operation');
  const input = params as Record<string, unknown>;
  if (Object.keys(input).some(key => !allowed.includes(key)) || !validName(input.collection, 64)) return fail('INVALID_INPUT', 'Invalid Local Storage input');
  const collection = input.collection, doc = load(raw);
  if (operation === 'list') {
    const cursor = input.cursor ?? '', limit = input.limit ?? 32;
    if ((cursor !== '' && !validName(cursor, 128)) || !Number.isInteger(limit) || (limit as number) < 1 || (limit as number) > 64) return fail('INVALID_INPUT', 'Invalid Local Storage page');
    const sorted = doc.records.filter(record => record.collection === collection && record.key > (cursor as string)).sort((a, b) => a.key < b.key ? -1 : a.key > b.key ? 1 : 0);
    const records: StoredRecord[] = []; let bytes = 0;
    for (const record of sorted) {
      const value = snapshot(record), count = size(value);
      if (records.length >= (limit as number) || bytes + count > 48 * 1024) break;
      records.push(value); bytes += count;
    }
    return { value: { records, nextCursor: sorted.length > records.length ? records.at(-1)?.key ?? null : null } };
  }
  if (operation === 'changes') {
    const since = input.since;
    if (since === null) return { value: { changes: [], cursor: doc.revision, reset: false } };
    if (!revision(since) || since > doc.revision) return fail('INVALID_INPUT', 'Invalid Local Storage change cursor');
    if (since < doc.revision - 256) return { value: { changes: [], cursor: doc.revision, reset: true } };
    const scanned = doc.changes.filter(change => change.revision > since).slice(0, 64);
    return { value: { changes: scanned.filter(change => change.collection === collection).map(({ collection: _collection, ...change }) => change), cursor: scanned.at(-1)?.revision ?? since, reset: false } };
  }
  if (!validName(input.key, 128)) return fail('INVALID_INPUT', 'Invalid Local Storage key');
  const key = input.key, previous = doc.records.find(record => record.collection === collection && record.key === key);
  if (operation === 'get') return { value: previous ? snapshot(previous) : null };
  if (Object.hasOwn(input, 'expectedRevision')) {
    const expected = input.expectedRevision;
    if (expected !== null && (!revision(expected) || expected < 1)) return fail('INVALID_INPUT', 'Invalid Local Storage revision');
    if (expected !== (previous?.revision ?? null)) return fail('CONFLICT', 'Local Storage revision changed');
  }
  if (operation === 'delete' && !previous) return { value: { removed: false } };
  if (doc.revision >= Number.MAX_SAFE_INTEGER) return fail('CONFLICT', 'Local Storage revision exhausted');
  const next = doc.revision + 1;
  let value: StoredRecord | { removed: boolean };
  if (operation === 'set') {
    const data: StoredJson = jsonSnapshot(input.value), bytes = size(data);
    if (bytes > 16 * 1024) return fail('INVALID_INPUT', 'Local Storage value exceeds 16 KiB');
    const others = doc.records.filter(record => record !== previous);
    if (others.length >= 256 || others.reduce((total, record) => total + size(record.value), bytes) > 1024 * 1024) return fail('CONFLICT', 'Local Storage record quota exceeded');
    const record: RecordEntry = { collection, key, value: data, revision: next, updatedAt: Date.now() };
    doc.records = [...others, record]; value = snapshot(record);
  } else {
    doc.records = doc.records.filter(record => record !== previous); value = { removed: true };
  }
  doc.revision = next;
  doc.changes.push({ collection, key, revision: next, kind: operation as 'set' | 'delete' });
  doc.changes = doc.changes.slice(-256);
  return { value, document: JSON.stringify(doc) };
}
