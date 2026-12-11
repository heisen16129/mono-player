import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import ts from 'typescript';
import * as vue from 'vue';

async function load(name) {
  const source = await readFile(new URL(name, import.meta.url), 'utf8');
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const module = { exports: {} };
  new Function('require', 'module', 'exports', compiled)(name => {
    if (name === 'vue') return vue;
    if (name === '../../utils/error' || name === '../../../utils/error') return { getErrorMessage: String };
    if (name === '../../ui-settings/panelSnapshot') return { createPanelSnapshot };
    throw new Error('Unexpected import: ' + name);
  }, module, module.exports);
  return module.exports;
}

const { createSettingsTabs } = await load('./model.ts');
const { createPanelSnapshot } = await load('./panelSnapshot.ts');

test('opening system settings directly loads the cache breakdown', async () => {
  const { createCachePanelState } = await load('../storage-cache-settings/composables/useAudioCacheSettings.ts');
  const panel = createSettingsTabs();
  const child = { 'mono.ui-settings': panel, effect: effect => effect() };
  const ctx = { inject: (_keys, callback) => callback(child), effect: () => {} };
  const stats = { files: 1, bytes: 1024, directories: [{ files: 1, bytes: 1024 }] };
  const { status } = createCachePanelState(ctx, {
    $subscribe: async () => ({ done: Promise.resolve(), close: async () => {} }),
    cacheStatus: async () => stats,
  });
  const close = panel.openPanel('system');
  await panel.readSettingsPanel({ tab: 'system' });
  assert.deepEqual(status.value.value, stats);
  close();
});

test('a closed settings tab reuses its snapshot until the source changes', async () => {
  const panel = createSettingsTabs();
  const child = { 'mono.ui-settings': panel, effect: effect => effect() };
  let calls = 0, change;
  const ctx = { inject: (_keys, callback) => callback(child), effect: () => {} };
  const snapshot = createPanelSnapshot(ctx, 'playback', {
    id: 'storage', load: async () => ++calls,
    async subscribe(listener) { change = listener; return async () => {}; },
  });
  const closeFirst = panel.openPanel('playback');
  assert.deepEqual(await panel.readSettingsPanel({ tab: 'playback' }), { storage: 1 });
  closeFirst();
  const closeSecond = panel.openPanel('playback');
  assert.deepEqual(await panel.readSettingsPanel({ tab: 'playback' }), { storage: 1 });
  closeSecond();
  change();
  assert.equal(calls, 1);
  assert.equal(snapshot.value.value, 1);
  const closeLast = panel.openPanel('playback');
  assert.deepEqual(await panel.readSettingsPanel({ tab: 'playback' }), { storage: 2 });
  closeLast();
});
