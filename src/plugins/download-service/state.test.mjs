import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import ts from 'typescript';
const source = await readFile(new URL('./state.ts', import.meta.url), 'utf8');
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText;
const { createDownloadState } = await import(`data:text/javascript;base64,${Buffer.from(compiled).toString('base64')}`);
const snapshot = { downloaded: [], downloading: [], downloadedKeys: [], pendingKeys: [] };
test('a burst of progress refreshes coalesces into one trailing query', async () => {
  let calls = 0, release;
  const state = createDownloadState({ snapshot: async () => { calls++; if (calls === 1) await new Promise(resolve => { release = resolve; }); return snapshot; } }, () => {});
  const refreshes = Array.from({ length: 100 }, () => state.controller.refresh());
  assert.equal(calls, 1);
  release();
  await Promise.all(refreshes);
  assert.equal(calls, 2);
  state.dispose();
});
test('a failed refresh does not block later queue updates', async () => {
  let calls = 0;
  const state = createDownloadState({ snapshot: async () => { if (++calls === 1) throw new Error('temporary'); return snapshot; } }, () => {});
  await assert.rejects(state.controller.refresh(), /temporary/);
  assert.equal(await state.controller.refresh(), snapshot);
  state.dispose();
});
