import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { setImmediate as settle } from 'node:timers/promises';
import test from 'node:test';
import ts from 'typescript';
import * as vue from 'vue';

const source = await readFile(new URL('./useAppBootstrap.ts', import.meta.url), 'utf8');
const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } });
const module = { exports: {} };
new Function('require', 'module', 'exports', outputText)(id => ({
  vue,
  '../utils/error': { getErrorMessage: error => error.message },
  '../plugin-host/startup/state': { recordStartupStage() {} },
}[id]), module, module.exports);
const { useAppBootstrap } = module.exports;
const deferred = () => { let resolve, reject; const promise = new Promise((yes, no) => { resolve = yes; reject = no; }); return { promise, resolve, reject }; };

function fixture() {
  const context = vue.shallowRef(), library = vue.shallowRef(), playback = vue.shallowRef(), ready = vue.ref(false), isAppReady = vue.ref(false);
  const calls = [];
  const player = {
    error: null,
    async loadStartupTheme(isCurrent) {
      const { id, wait } = context.value;
      calls.push('theme-read:' + id);
      await wait;
      if (isCurrent()) calls.push('theme-applied:' + id);
    },
    async prepareStartupView() { calls.push('prepared:' + context.value.id); },
  };
  const renderer = vue.createRenderer({ createElement: () => ({}), insert() {}, remove() {}, patchProp() {} });
  const app = renderer.createApp({ setup() {
    useAppBootstrap({ applicationContext: context, library, playback, builtinUIReady: ready, isAppReady, player,
      loadLibraryPanelWidth: async () => {} });
    return () => vue.h('main');
  } });
  app.mount({});
  function activate(id, { theme, current } = {}) {
    context.value = { id, wait: theme, get: () => undefined };
    library.value = {};
    playback.value = { async initializeStartup() { calls.push('playback:' + id); await current; } };
    ready.value = true;
  }
  function retire() { ready.value = false; context.value = library.value = playback.value = undefined; }
  return { activate, retire, calls, isAppReady, player, dispose: () => app.unmount() };
}

test('hot reload restores the theme and playback without changing the native connection', async () => {
  const ui = fixture();
  try {
    ui.activate('initial');
    await settle();
    assert.equal(ui.isAppReady.value, true);
    ui.retire();
    await settle();
    assert.equal(ui.isAppReady.value, false);
    const current = deferred();
    ui.activate('replacement', { current: current.promise });
    await settle();
    assert.equal(ui.isAppReady.value, false);
    current.resolve();
    await settle();
    assert.equal(ui.isAppReady.value, true);
    assert.deepEqual(ui.calls, [
      'theme-read:initial', 'theme-applied:initial', 'playback:initial', 'prepared:initial',
      'theme-read:replacement', 'theme-applied:replacement', 'playback:replacement', 'prepared:replacement',
    ]);
  } finally { ui.dispose(); }
});

test('a superseded theme response or error cannot change the new session', async () => {
  for (const rejected of [false, true]) {
    const ui = fixture();
    try {
      const stale = deferred();
      ui.activate('old', { theme: stale.promise });
      await settle();
      ui.retire();
      ui.activate('current');
      await settle();
      if (rejected) stale.reject(new Error('stale timeout')); else stale.resolve();
      await settle();
      assert.equal(ui.player.error, null);
      assert.equal(ui.isAppReady.value, true);
      assert.deepEqual(ui.calls, ['theme-read:old', 'theme-read:current', 'theme-applied:current', 'playback:current', 'prepared:current']);
    } finally { ui.dispose(); }
  }
});

test('old playback completion does not release the new shell early', async () => {
  const ui = fixture();
  try {
    const old = deferred(), current = deferred();
    ui.activate('old', { current: old.promise });
    await settle();
    ui.retire();
    ui.activate('current', { current: current.promise });
    await settle();
    old.resolve();
    await settle();
    assert.equal(ui.isAppReady.value, false);
    assert.ok(!ui.calls.some(call => call.startsWith('prepared:')));
    current.resolve();
    await settle();
    assert.equal(ui.calls.at(-1), 'prepared:current');
    assert.equal(ui.isAppReady.value, true);
  } finally { ui.dispose(); }
});
