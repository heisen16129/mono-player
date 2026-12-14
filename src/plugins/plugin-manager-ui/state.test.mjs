import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { setImmediate as settle } from 'node:timers/promises';
import ts from 'typescript';

const source = await readFile(new URL('./state.ts', import.meta.url), 'utf8');
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText;
const { createPluginManagerState } = await import(`data:text/javascript;base64,${Buffer.from(compiled).toString('base64')}`);
function deferred() {
  let resolve;
  const promise = new Promise(done => { resolve = done; });
  return { promise, resolve };
}
const data = id => ({ packages: [{ manifest: { id } }], instances: [] });

test('runtime changes during the first query show its result and coalesce into one trailing query', async () => {
  const first = deferred(), next = deferred();
  let calls = 0;
  const state = createPluginManagerState(() => ++calls === 1 ? first.promise : next.promise);
  const loading = state.refresh();
  await settle();
  for (let index = 0; index < 100; index++) assert.equal(state.refresh(), loading);
  assert.equal(calls, 1);
  first.resolve(data('installed'));
  await settle();
  assert.equal(calls, 2);
  assert.equal(state.getSnapshot().packages[0].manifest.id, 'installed');
  assert.equal(state.getSnapshot().loaded, true);
  assert.equal(state.getSnapshot().loading, true);
  next.resolve(data('latest'));
  await loading;
  assert.equal(state.getSnapshot().packages[0].manifest.id, 'latest');
  assert.equal(state.getSnapshot().loading, false);
  state.dispose();
});

test('leaving the page retains data and runtime changes still update it before returning', async () => {
  let value = data('first'), notifications = 0, calls = 0;
  const state = createPluginManagerState(async () => { calls++; return value; });
  const leave = state.subscribe(() => { notifications++; });
  await state.refresh();
  leave();
  const before = notifications;
  value = data('while-hidden');
  await state.refresh();
  assert.equal(notifications, before);
  assert.equal(state.getSnapshot().packages[0].manifest.id, 'while-hidden');
  assert.equal(state.getSnapshot().loaded, true);
  const returnToPage = state.subscribe(() => { notifications++; });
  assert.equal(calls, 2);
  returnToPage();
  state.dispose();
});

test('a failed initial read is not a successful empty list, and retry can load an empty list', async () => {
  const error = new Error('read failed');
  let fail = true;
  const state = createPluginManagerState(async () => {
    if (fail) throw error;
    return { packages: [], instances: [] };
  });
  await assert.rejects(state.refresh(), error);
  assert.equal(state.getSnapshot().loaded, false);
  assert.equal(state.getSnapshot().loading, false);
  assert.equal(state.getSnapshot().error, error);
  fail = false;
  await state.refresh();
  assert.equal(state.getSnapshot().loaded, true);
  assert.equal(state.getSnapshot().error, null);
  assert.deepEqual(state.getSnapshot().packages, []);
  state.dispose();
});

test('a failed background refresh retains the last successful list', async () => {
  let fail = false;
  const state = createPluginManagerState(async () => {
    if (fail) throw new Error('temporarily unavailable');
    return data('installed');
  });
  await state.refresh();
  fail = true;
  await assert.rejects(state.refresh(), /temporarily unavailable/);
  assert.equal(state.getSnapshot().packages[0].manifest.id, 'installed');
  assert.equal(state.getSnapshot().loaded, true);
  state.dispose();
});

test('disposing the plugin ignores in-flight results and refuses further reads', async () => {
  const read = deferred();
  const state = createPluginManagerState(() => read.promise);
  const pending = state.refresh();
  await settle();
  state.dispose();
  read.resolve(data('late'));
  await pending;
  assert.equal(state.getSnapshot().loaded, false);
  await assert.rejects(state.refresh(), /stopped/);
});

const catalogSource = await readFile(new URL('./utils/pluginPageCatalog.ts', import.meta.url), 'utf8');
const catalogModule = ts.transpileModule(catalogSource, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText;
const { pluginPagePackages, filterPluginPagePackages } = await import(`data:text/javascript;base64,${Buffer.from(catalogModule).toString('base64')}`);

test('experimental visibility and search work for both builtins and third-party packages', () => {
  const item = (id, trust, experimental) => ({ manifest: { id, name: id, version: '1.0.0', experimental }, trust, desired: 'enabled' });
  const stableBuiltin = item('mono.stable', 'builtin');
  const stableExternal = item('org.test.stable', 'untrusted', false);
  const labBuiltin = item('mono.lab', 'builtin', true);
  const labExternal = item('org.test.lab', 'untrusted', true);
  const list = pluginPagePackages([stableBuiltin, stableExternal, labBuiltin, labExternal]);
  assert.deepEqual(filterPluginPagePackages(list, false, ''), [stableExternal]);
  assert.deepEqual(filterPluginPagePackages(list, true, ''), [stableExternal, labBuiltin, labExternal]);
  assert.deepEqual(filterPluginPagePackages(list, false, 'lab'), []);
  assert.deepEqual(filterPluginPagePackages(list, true, ' LAB '), [labBuiltin, labExternal]);
  assert.equal(labBuiltin.desired, 'enabled');
  assert.equal(labExternal.desired, 'enabled');
});
