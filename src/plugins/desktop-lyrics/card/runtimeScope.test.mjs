import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { Context } from '@deepseek-ai/cordis';
import ts from 'typescript';
import * as vue from 'vue';

async function load(path, dependencies = {}) {
  const source = await readFile(new URL(path, import.meta.url), 'utf8');
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const exports = {};
  new Function('require', 'exports', outputText)(name => {
    assert.ok(dependencies[name], `Unexpected import: ${name}`);
    return dependencies[name];
  }, exports);
  return exports;
}

const pack = {
  trust: 'untrusted', desired: 'enabled', revision: 'test-revision', dataVersion: 1,
  grants: ['services.call', 'playback.read', 'lyrics.read'],
  manifest: { id: 'test.lyrics-card', dataVersion: 1, modules: [
    { runtime: 'isolated-web', desktopCard: { name: 'Card', width: 380, height: 540 } },
  ] },
};
const platform = await load('../../content/external-pages/platform.ts', {
  '../../../plugin-host/package-management/packages': { listHostPackages: async () => [pack] },
  '../replacementChoices': { getReplacementChoices: () => ({}) },
});
const catalog = await load('./catalog.ts');
const keep = component => component;
const { createCardLyricsPlugin } = await load('./index.ts', {
  vue,
  '../../remote-client/vue': { withPluginContext: keep },
  '../../plugin-manager-ui/runtimeEvents': { bindRuntimeEvents() {} },
  './sessions': { createCardSessions: () => ({ open() {}, close() {} }) },
  '../../../plugin-host/pages/host': { createPluginPageHost: () => ({}) },
  './manifest.json': { configSchema: { fields: [] } },
  './DesktopCard.vue': { default: {} },
  './ExternalCard.vue': { default: {} },
  './catalog': catalog,
  '../../content/external-pages/platform': platform,
  '../../../composables/useArtworkResource': { withArtwork: keep },
});

test('the independent desktop lyrics card activates with no app runtime-instance service', async () => {
  const ctx = new Context();
  ctx.provide('mono.remote-client', {});
  const entries = new Map();
  const fiber = ctx.plugin(createCardLyricsPlugin({
    register(styles) {
      for (const style of styles) entries.set(style.value, style);
      return () => { for (const style of styles) entries.delete(style.value); };
    },
  }));
  try {
    await fiber;
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(entries.get('plugin:test.lyrics-card')?.bindings.expectedRevision, 'test-revision');
  } finally { await fiber.dispose(); }
  assert.equal(entries.size, 0);
});

test('the app content scope still reads and subscribes to its optional runtime-instance service', async () => {
  const ctx = new Context();
  const instances = [{ instanceId: 'background', state: 'running' }];
  let listener;
  ctx.provide('mono.runtime-instances', {
    getSnapshot: () => instances,
    subscribe(fn) { listener = fn; return () => { listener = undefined; }; },
  });
  let host;
  const fiber = ctx.plugin({ apply(child) { host = platform.externalPageCatalogHost(child); } });
  try {
    await fiber;
    assert.deepEqual(host.getInstances(), instances);
    let changed = 0;
    const stop = host.subscribeInstances(() => changed++);
    listener();
    stop();
    assert.equal(changed, 1);
    assert.equal(listener, undefined);
  } finally { await fiber.dispose(); }
});
