import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import ts from 'typescript';
import { shallowReactive } from 'vue';

const source = await readFile(new URL('./settingsLoading.ts', import.meta.url), 'utf8');
const fields = JSON.parse(await readFile(new URL('../../../packages/plugin-contracts/src/settings-fields.json', import.meta.url), 'utf8'));
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
}).outputText;
const module = { exports: {} };
new Function('require', 'module', 'exports', compiled)(name => name === 'vue' ? { shallowReactive } : fields, module, module.exports);
const { createSettingsLoading } = module.exports;

test('waits for every settings owner during startup and shares an in-flight read', async () => {
  const loading = createSettingsLoading();
  const reads = [];
  const writes = [];
  const projected = new Map();
  let finishBackground;
  const backgroundRead = new Promise(resolve => { finishBackground = resolve; });
  async function mount(id, value) {
    const remote = {
      async $subscribe() { return { close: async () => {}, done: Promise.resolve() }; },
      async read({ namespace }) {
        reads.push([id, namespace]);
        return namespace === 'mono.background-media' ? backgroundRead : value;
      },
      async update({ namespace, patch }) {
        writes.push([id, namespace, patch]);
        return patch;
      },
    };
    const ctx = { effect() {}, remote: { 'mono.settings-host-service': remote } };
    await loading.wrap(id, { name: id, inject: [], apply() {} }).apply(ctx);
  }
  await mount('mono.library', { musicDirs: ['music'] });
  await mount('mono.lyrics-page-ui', { lyricFontSize: 20 });
  loading.subscribe((namespace, value) => projected.set(namespace, value));
  let finished = false;
  const startup = loading.loadStartup().then(result => { finished = true; return result; });
  const opened = loading.read('mono.background-media');
  await loading.load('mono.library');
  assert.deepEqual(projected.get('mono.library'), { musicDirs: ['music'] });
  assert.equal(finished, false);
  finishBackground({ lyricsBackground: { blur: 8 } });
  assert.deepEqual(await opened, { lyricsBackground: { blur: 8 } });
  assert.deepEqual(await startup, []);
  assert.deepEqual(reads.filter(([, namespace]) => namespace === 'mono.background-media'), [
    ['mono.lyrics-page-ui', 'mono.background-media'],
  ]);
  await loading.update('mono.lyrics-page-ui', { lyricFontSize: 23 });
  assert.deepEqual(writes, [['mono.lyrics-page-ui', 'mono.lyrics-page-ui', { lyricFontSize: 23 }]]);
  assert.deepEqual(projected.get('mono.lyrics-page-ui'), { lyricFontSize: 23 });
});

test('reports a failed startup group and lets the owner retry it', async () => {
  const loading = createSettingsLoading();
  let attempts = 0;
  const remote = {
    async $subscribe() { return { close: async () => {}, done: Promise.resolve() }; },
    async read() {
      if (++attempts === 1) throw new Error('Temporary read failure');
      return { downloadDir: 'music' };
    },
  };
  await loading.wrap('mono.downloads-manager', { apply() {} }).apply({
    effect() {},
    remote: { 'mono.settings-host-service': remote },
  });
  assert.deepEqual(await loading.loadStartup(), ['mono.download-service']);
  assert.deepEqual(await loading.read('mono.download-service'), { downloadDir: 'music' });
  assert.equal(attempts, 2);
});
