import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import ts from 'typescript';

async function load(file, imports = {}) {
  const source = await readFile(new URL(file, import.meta.url), 'utf8');
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const exports = {};
  new Function('require', 'exports', outputText)(key => imports[key], exports);
  return exports;
}

test('local KV reloads large documents and returns oversized records on their own page', async () => {
  const { operate } = await load('./records.ts', {
    '../storage-domain/spec': await load('../storage-domain/spec.ts'),
  });
  let raw = null;
  const call = (method, params) => {
    const result = operate(raw, 'storage.kv.' + method, { collection: 'test', ...params });
    raw = result.document ?? raw;
    return result.value;
  };
  for (let i = 0; i < 256; i++) call('set', { key: 'k' + i, value: i });
  const value = 'x'.repeat(1024 * 1024 + 1);
  call('set', { key: 'big', value });
  const page = call('list', {});
  assert.equal(page.records.length, 1);
  assert.equal(page.records[0].value, value);
  assert.equal(page.nextCursor, 'big');
  assert.equal(call('list', { cursor: page.nextCursor }).records[0].key, 'k0');
  assert.throws(() => call('set', { key: 'big', value: 0, expectedRevision: null }), { code: 'CONFLICT' });
});
