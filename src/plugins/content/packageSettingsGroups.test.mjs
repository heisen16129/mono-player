import test from 'node:test';
import assert from 'node:assert/strict';
import ts from 'typescript';
import { readFile } from 'node:fs/promises';
const source = await readFile(new URL('./packageSettingsGroups.ts',import.meta.url),'utf8');
const js = ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext}}).outputText;
const { groupPackageSettingsRows } = await import('data:text/javascript,'+encodeURIComponent(js));
const manifest = JSON.parse(await readFile(new URL('../../../plugins/folia-bravais/manifest.json',import.meta.url),'utf8').catch(error => { if (error.code === 'ENOENT') return 'null'; throw error; }));
const fields = manifest?.modules[0].uiSlots.find(slot => slot.view==='config').fields
  .map(key=>({key,field:manifest.configSchema.fields[key]}));
const asKeys = (entries, values) => Object.fromEntries(groupPackageSettingsRows(entries,values)
  .map(group=>[group.key,group.items.map(row=>row.key)]));
test('Folia groups brightness under lighting and strength under tint without changing their settings', { skip: !manifest && 'Folia Bravais source is local' }, () => {
  const on = asKeys(fields,{wallBrightness:70,posterTintStrength:40});
  assert.deepEqual(on.wallLighting,['wallLighting','wallBrightness']);
  assert.deepEqual(on.posterTint,['posterTint','posterTintStrength']);
  assert.equal(on.wallBrightness,undefined);
  assert.equal(on.posterTintStrength,undefined);
  const off = asKeys(fields,{wallLighting:'off',posterTint:false,wallLight:'soft'});
  assert.deepEqual(off.wallLighting,['wallLighting']);
  assert.deepEqual(off.posterTint,['posterTint']);
  assert.deepEqual(off.wallLight,['wallLight','wallWindows']);
});
test('a slider can render on a different tab when its controller is not listed there', { skip: !manifest && 'Folia Bravais source is local' }, () => {
  const slider = fields.filter(row=>row.key==='wallBrightness');
  assert.deepEqual(asKeys(slider,{wallLighting:'on'}),{wallBrightness:['wallBrightness']});
  assert.deepEqual(asKeys(slider,{wallLighting:'off'}),{});
});
