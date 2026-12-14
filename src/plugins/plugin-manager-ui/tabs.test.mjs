import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import ts from 'typescript';

async function load(path, replace = source => source) {
  const source = await readFile(new URL(path, import.meta.url), 'utf8');
  const compiled = ts.transpileModule(replace(source), {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  return import('data:text/javascript;base64,' + Buffer.from(compiled).toString('base64'));
}
const { createSlotRegistry } = await load('../ui-slots/registry.ts');
const { registerPluginPageTab } = await load('./contribution.ts', source =>
  source.replace("import Tab from './components/PluginPageTab.vue';", 'const Tab = {};'));

test('plugin tabs wait for their owner, sort by order and remove their panel when disabled', () => {
  const registry = createSlotRegistry();
  const effects = [];
  const ctx = { 'mono.slots': registry, effect: run => effects.push(run()) };
  const market = {};
  const tools = {};
  registerPluginPageTab(ctx, { id: 'market', labelKey: 'market', order: 10, searchLabelKey: 'market.search' }, market);
  registerPluginPageTab(ctx, { id: 'tools', labelKey: 'tools', order: 5 }, tools);
  assert.equal(registry.kindOf('plugins.tabs'), undefined);
  const withdrawPage = registry.register('root', {
    kind: 'single', component: {}, children: { 'plugins.tabs': { kind: 'list' }, 'plugins.tab': { kind: 'keyed' } },
  });
  const owner = registry.resolveRoot()[0].owner;
  assert.deepEqual(registry.resolve(owner, 'plugins.tabs').map(tab => tab.bindings.id), ['tools', 'market']);
  const panel = registry.resolve(owner, 'plugins.tab', { query: 'AMLL', refreshToken: 2 }, 'market')[0];
  assert.equal(panel.component, market);
  assert.deepEqual(panel.bindings, { query: 'AMLL', refreshToken: 2, searchLabelKey: 'market.search' });
  assert.equal(registry.resolve(owner, 'plugins.tab', {}, 'tools')[0].bindings.searchLabelKey, undefined);
  assert.equal(registry.resolve(owner, 'plugins.tab', {}, 'installed').length, 0);
  effects[0]();
  assert.deepEqual(registry.resolve(owner, 'plugins.tabs').map(tab => tab.bindings.id), ['tools']);
  assert.equal(registry.has('plugins.tab', 'market'), false);
  assert.throws(() => registerPluginPageTab(ctx, { id: 'installed', order: 0 }, {}), /reserved/);
  withdrawPage();
  assert.equal(registry.kindOf('plugins.tab'), undefined);
  registry.dispose();
});
