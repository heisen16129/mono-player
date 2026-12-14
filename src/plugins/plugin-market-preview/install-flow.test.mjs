import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import ts from 'typescript';

const source = await readFile(new URL('./install-flow.ts', import.meta.url), 'utf8');
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext } }).outputText;
const { installFromMarket } = await import('data:text/javascript;base64,' + Buffer.from(compiled).toString('base64'));

test('one click waits for a verified download and then installs, but a saved pack skips download', async () => {
  const calls = [];
  const ops = { download: async () => { calls.push('verified download'); }, install: async () => { calls.push('install'); return 'revision'; } };
  assert.equal(await installFromMarket(false, ops), 'revision');
  assert.deepEqual(calls, ['verified download', 'install']);
  calls.length = 0;
  assert.equal(await installFromMarket(true, ops), 'revision');
  assert.deepEqual(calls, ['install']);
});

test('failed verification never invokes installation', async () => {
  await assert.rejects(() => installFromMarket(false, {
    download: async () => { throw new Error('checksum mismatch'); },
    install: async () => assert.fail('must not install a rejected package'),
  }), /checksum mismatch/);
});
