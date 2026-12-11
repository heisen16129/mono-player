import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import ts from 'typescript';
import * as vue from 'vue';
async function load(invoke) {
  const source = await readFile(new URL('./useAppUpdate.ts', import.meta.url), 'utf8');
  const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const exports = {};
  new Function('require', 'exports', compiled)(name => name === 'vue' ? vue : name.endsWith('/app') ? { getVersion: async () => '0.1.1' } : { invoke, Channel: class {} }, exports);
  return exports.useAppUpdate;
}
test('checking and downloading never install; failed download can retry and remount preserves progress', async () => {
  const calls = []; let fail = true;
  const useUpdate = await load(async (name, args) => {
    calls.push(name);
    if (name === 'app_update_check') return { currentVersion: '0.1.1', version: '0.1.2' };
    if (name === 'app_update_download') {
      if (fail) throw new Error('signature rejected');
      args.progress.onmessage({ received: 50, total: 100 });
    }
  });
  const state = useUpdate();
  await state.install(); assert.deepEqual(calls, []);
  await state.check(); await state.download();
  assert.equal(state.phase.value, 'available'); assert.match(state.error.value, /signature/);
  fail = false; await state.download();
  assert.equal(useUpdate().phase.value, 'downloaded'); assert.equal(state.received.value, 50);
  assert.equal(calls.includes('app_update_install'), false);
  await state.install(); assert.equal(calls.at(-1), 'app_update_install');
});
test('concurrent checks are suppressed and network failure permits retry', async () => {
  let reject, calls = 0;
  const useUpdate = await load(() => { calls++; return new Promise((_, r) => reject = r); });
  const state = useUpdate(); const checking = state.check();
  await state.check(); assert.equal(calls, 1);
  reject(new Error('offline')); await checking;
  assert.equal(state.busy.value, false); assert.equal(state.phase.value, 'idle');
});
test('no update is shown as latest', async () => {
  const useUpdate = await load(async () => ({ currentVersion: '0.1.1' }));
  const state = useUpdate(); await state.check(); assert.equal(state.phase.value, 'latest');
});
