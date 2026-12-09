import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { setImmediate as settle } from 'node:timers/promises';
import { compileScript, parse } from '@vue/compiler-sfc';
import ts from 'typescript';
import * as vue from 'vue';

const source = await readFile(new URL('./ProfileSwitcher.vue', import.meta.url), 'utf8');
const script = compileScript(parse(source).descriptor, { id: 'profile-switcher-test', inlineTemplate: true });
const compiled = ts.transpileModule(script.content, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
async function compileModule(path) {
  const source = await readFile(new URL(path, import.meta.url), 'utf8');
  return ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
}
function evaluate(code, imports) {
  const module = { exports: {} };
  new Function('require', 'module', 'exports', code)(name => {
    assert.ok(imports[name], `Unexpected import: ${name}`);
    return imports[name];
  }, module, module.exports);
  return module.exports;
}
const model = await compileModule('../ui-settings/model.ts');
const panelSnapshot = await compileModule('../ui-settings/panelSnapshot.ts');
const profilePanel = await compileModule('./profilePanel.ts');

const profiles = { current: 'all', selected: 'all', names: ['all'] };
const subscription = () => ({ close: async () => {}, done: Promise.resolve() });
function deferred() {
  let resolve;
  const promise = new Promise(done => { resolve = done; });
  return { promise, resolve };
}
function fixture(t, { subscribe = async () => subscription(), watch = async () => {}, read = async () => profiles, web = false } = {}) {
  const panel = evaluate(model, {}).createSettingsTabs();
  const child = { 'mono.ui-settings': panel, effect: effect => effect() };
  const remote = { subscribe, call: watch };
  const ctx = { 'mono.remote-client': remote, inject: (_keys, run) => run(child), effect: () => {} };
  const profileAccess = { listBuiltinProfiles: read, selectBuiltinProfile: async () => profiles };
  const snapshot = evaluate(profilePanel, {
    '../ui-settings/panelSnapshot': evaluate(panelSnapshot, { vue, '../../utils/error': { getErrorMessage: String } }),
    '../../plugin-host/boot/profileAccess': profileAccess,
    '../../platform/host/index': { hostClient: web ? { listProfiles: read } : {} },
  }).createProfilePanel(ctx);
  const component = evaluate(compiled, {
    vue: { ...vue, withDirectives: vnode => vnode },
    '../remote-client/vue': { usePluginContext: () => ctx },
    '../ui-language/settingsText': { settingsText: key => key },
    '../../plugin-host/boot/profileAccess': profileAccess,
  }).default;
  const render = component.setup({ english: false, snapshot });
  let close;
  t.after(() => { close?.(); panel.dispose(); });
  function nodes(value = render({}, [])) {
    if (Array.isArray(value)) return value.flatMap(child => nodes(child));
    if (!value || typeof value !== 'object') return [];
    return [value, ...nodes(value.children)];
  }
  const text = vnode => typeof vnode?.children === 'string' ? vnode.children : (vnode?.children ?? []).map(text).join('');
  return {
    mount: () => { close = panel.openPanel('plugins'); return panel.readSettingsPanel({ tab: 'plugins' }); },
    reopen: () => { close?.(); close = panel.openPanel('plugins'); return panel.readSettingsPanel({ tab: 'plugins' }); },
    button: label => nodes().find(node => node.type === 'button' && text(node) === label),
    loading: () => nodes().some(node => node.type === 'small' && text(node) === 'loading.profiles'),
    hasText: label => nodes().some(node => typeof node.children === 'string' && node.children.includes(label)),
    hasError: () => nodes().some(node => node.props?.role === 'alert'),
  };
}

test('Web lists its profiles without subscribing to desktop profile changes', async t => {
  const list = fixture(t, {
    web: true,
    subscribe: () => assert.fail('Web must not subscribe to desktop profile changes'),
    read: async () => ({ current: 'all', selected: 'offline', names: ['all', 'offline'] }),
  });
  await list.mount();
  assert.equal(list.loading(), false);
  assert.equal(list.hasText('offline'), true);
});

test('initial render and each preparation stage show loading until profiles arrive', async t => {
  const subscribing = deferred(), watching = deferred(), reading = deferred();
  const f = fixture(t, { subscribe: () => subscribing.promise, watch: () => watching.promise, read: () => reading.promise });
  assert.equal(f.button('retry'), undefined);
  assert.equal(f.loading(), true);
  const mounting = f.mount();
  await settle();
  assert.equal(f.button('retry'), undefined);
  assert.equal(f.loading(), true);
  subscribing.resolve(subscription()); await settle();
  assert.equal(f.button('retry'), undefined);
  assert.equal(f.loading(), true);
  watching.resolve(); await settle();
  assert.equal(f.button('retry'), undefined);
  assert.equal(f.loading(), true);
  reading.resolve(profiles); await mounting;
  assert.equal(f.loading(), false);
  assert.equal(f.button('retry'), undefined);
  assert.equal(f.hasText('all'), true);
});

test('a failed read shows retry, which returns to loading and then the loaded profiles', async t => {
  let fail = true;
  const f = fixture(t, { read: async () => { if (fail) throw new Error('read failed'); return profiles; } });
  await f.mount();
  assert.ok(f.button('retry'));
  assert.equal(f.loading(), false);
  assert.equal(f.hasError(), true);
  fail = false;
  const retrying = f.button('retry').props.onClick();
  assert.equal(f.button('retry'), undefined);
  assert.equal(f.loading(), true);
  await retrying;
  await settle();
  assert.equal(f.hasError(), false);
  assert.equal(f.loading(), false);
  assert.equal(f.button('retry'), undefined);
  assert.equal(f.hasText('all'), true);
});

test('reopening the profiles card uses the previous snapshot', async t => {
  let reads = 0;
  const f = fixture(t, { read: async () => { reads++; return profiles; } });
  await f.mount();
  await f.reopen();
  assert.equal(reads, 1);
  assert.equal(f.hasText('all'), true);
});
