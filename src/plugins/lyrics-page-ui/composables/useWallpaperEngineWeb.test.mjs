import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import test from 'node:test';
import ts from 'typescript';
import * as vue from 'vue';

const source = await readFile(new URL('./useWallpaperEngineWeb.ts', import.meta.url), 'utf8');
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
});
const turn = () => new Promise(resolve => setImmediate(resolve));

function setup({ desktop = true, start } = {}) {
  const stops = [];
  const selected = vue.ref(null);
  const scope = vue.effectScope();
  const mod = { exports: {} };
  const remote = {
    'mono.wallpaper-engine-host-service': {
      startWallpaperEngineWebBackground: start,
      async stopWallpaperEngineWebBackground({ sessionId }) { stops.push(sessionId); },
    },
  };
  new Function('require', 'module', 'exports', 'console', outputText)(id => ({
    vue, '@tauri-apps/api/core': { isTauri: () => desktop },
    '../../remote-client/vue': { usePluginContext: () => ({ remote }) },
  }[id]), mod, mod.exports, { warn() {} });
  const wallpaper = scope.run(() => mod.exports.useWallpaperEngineWeb(() => selected.value));
  return { selected, wallpaper, stops, close: () => scope.stop() };
}
const web = projectId => ({ projectId, manualRoot: null });
const session = sessionId => ({ sessionId, url: 'http://127.0.0.1:1234/example' });

test('the visible background waits for paint, not just a returned Web URL', async () => {
  let resolve;
  const harness = setup({ start: () => new Promise(done => { resolve = done; }) });
  const { selected, wallpaper, stops, close } = harness;
  selected.value = web('rain');
  assert.equal(wallpaper.phase.value, 'loading');
  await turn();
  resolve(session('a'));
  await turn();
  assert.equal(wallpaper.current.value.sessionId, 'a');
  assert.equal(wallpaper.phase.value, 'loading');
  wallpaper.ready();
  assert.equal(wallpaper.phase.value, 'ready');
  selected.value = null;
  assert.equal(wallpaper.phase.value, 'idle');
  await turn();
  assert.deepEqual(stops, ['a']);
  close();
});

test('only a failed or unsupported wallpaper uses the fallback', async () => {
  const preview = setup({ start: async () => session('bad-frame') });
  preview.selected.value = web('rain');
  await turn();
  assert.equal(preview.wallpaper.phase.value, 'loading');
  preview.wallpaper.fail();
  assert.equal(preview.wallpaper.phase.value, 'failed');
  await turn();
  assert.deepEqual(preview.stops, ['bad-frame']);
  assert.equal(preview.wallpaper.current.value, null);
  preview.close();
  const unsupported = setup({ desktop: false });
  unsupported.selected.value = web('rain');
  assert.equal(unsupported.wallpaper.phase.value, 'failed');
  unsupported.close();
});

test('an old session finishing late never reveals itself over the current wallpaper', async () => {
  let resolve;
  const preview = setup({ start: ({ projectId }) => projectId === 'first'
    ? new Promise(done => { resolve = done; }) : Promise.resolve(session('second')) });
  preview.selected.value = web('first');
  await turn();
  preview.selected.value = web('second');
  resolve(session('first'));
  await turn();
  assert.deepEqual(preview.stops, ['first']);
  assert.equal(preview.wallpaper.current.value.sessionId, 'second');
  assert.equal(preview.wallpaper.phase.value, 'loading');
  preview.close();
});
