import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import ts from 'typescript';
import { connectWallSettings, defaultWallSettings } from './ui/wall-settings.js';

const manifest = JSON.parse(await readFile(new URL('./manifest.json', import.meta.url), 'utf8'));
async function moduleUrl(path, dependencies = {}) {
  const source = await readFile(new URL(path, import.meta.url), 'utf8');
  const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } });
  return 'data:text/javascript,' + encodeURIComponent(outputText.replace(/from ['"]([^'"]+)['"]/g,
    (match, key) => dependencies[key] ? 'from ' + JSON.stringify(dependencies[key]) : match));
}
async function turn() { await new Promise(resolve => setImmediate(resolve)); }

test('the real Mono slot catalog adds and removes the Folia settings tab from the manifest', async () => {
  const { createSettingsTabs } = await import(await moduleUrl('../../src/plugins/ui-settings/model.ts'));
  const { createSlotRegistry, applicationSlotOwner } = await import(await moduleUrl('../../src/plugins/ui-slots/registry.ts'));
  const { createPackageSlotCatalog } = await import(await moduleUrl('../../src/plugins/content/packageSlotCatalog.ts', {
    '../ui-slots/replacementAddress': await moduleUrl('../../src/plugins/ui-slots/replacementAddress.ts'),
  }));
  const slots = createSlotRegistry({ 'settings.tab': { kind: 'keyed' } });
  const tabs = createSettingsTabs();
  const item = { manifest, desired: 'enabled', trust: 'untrusted', revision: 'preview', dataVersion: manifest.dataVersion, grants: manifest.permissions };
  let update;
  const stop = createPackageSlotCatalog(slots, {
    list: async () => [item], subscribe(cb) { update = cb; return () => {}; }, report(error) { throw error; },
  }, {}, { name: 'settings.tab', tabs });
  try {
    await turn();
    const [tab] = tabs.getSnapshot();
    assert.equal(tab.label, 'Folia');
    const [panel] = slots.resolve(applicationSlotOwner(slots), 'settings.tab', {}, tab.id);
    const spec = panel.bindings.spec;
    assert.equal(spec.view, 'config');
    assert.equal(spec.settingsCard, true);
    assert.deepEqual(spec.fields, ['wallLight', 'wallWindows', 'homeFiniteWall', 'collectionEdges', 'collectionTilt', 'seamDirection', 'seamClear', 'seamStyle', 'backdropLyrics', 'backdropBlur', 'wallLighting', 'wallBrightness', 'posterTint', 'posterTintStrength']);
    assert.deepEqual(Object.fromEntries(Object.entries(manifest.configSchema.fields).map(([key, field]) => [key, field.default])), defaultWallSettings);
    assert.equal(manifest.modules[0].uiSlots[0].slot, 'shell.home-layout');
    item.desired = 'disabled';
    update();
    await turn();
    assert.deepEqual(tabs.getSnapshot(), []);
  } finally { stop(); tabs.dispose(); }
});

test('native settings updates the same appearance that the Folia fallback writes', async () => {
  let changed, closed = 0, snapshot = { packageRevision: 'preview', revision: 0, valid: true, value: { ...defaultWallSettings } };
  const applied = [];
  const controller = connectWallSettings({
    async subscribe(topic, apply) { assert.equal(topic, 'config.changed'); changed = apply; return { initial: snapshot, async close() { closed++; } }; },
    async request(method, params) {
      if (method === 'config.get') return snapshot;
      assert.equal(method, 'config.set');
      assert.equal(params.packageRevision, snapshot.packageRevision);
      assert.equal(params.revision, snapshot.revision);
      snapshot = { ...snapshot, value: params.value, revision: snapshot.revision + 1 };
      return snapshot;
    },
  }, value => applied.push(value), error => { throw error; });
  await controller.ready;
  assert.deepEqual(applied.at(-1), defaultWallSettings);
  snapshot = { ...snapshot, revision: 1, value: { ...snapshot.value, wallLight: 'clear', wallLighting: 'off', wallBrightness: 78, posterTint: false, posterTintStrength: 22, collectionTilt: false, seamClear:false, seamStyle:'hatch', backdropBlur:true } };
  changed(snapshot);
  assert.deepEqual(applied.at(-1), { ...defaultWallSettings, wallLight: 'clear', wallWindows: 3, wallLighting: 'off', wallBrightness: 78, posterTint: false, posterTintStrength: 22, collectionEdges: true, collectionTilt: false, seamClear:false, seamStyle:'hatch', backdropBlur:true });
  await controller.set('collectionEdges', false);
  assert.deepEqual(snapshot.value, { ...defaultWallSettings, wallLight: 'clear', wallWindows: 3, wallLighting: 'off', wallBrightness: 78, posterTint: false, posterTintStrength: 22, collectionEdges: false, collectionTilt: false, seamClear:false, seamStyle:'hatch', backdropBlur:true });
  controller.dispose();
  assert.equal(closed, 1);
});
