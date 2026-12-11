import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { setImmediate as settle } from 'node:timers/promises';
import * as vue from 'vue';
import ts from 'typescript';

async function load(file, imports = {}) {
  const source = await readFile(new URL(file, import.meta.url), 'utf8');
  const code = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const exports = {};
  new Function('require', 'exports', code)(key => key === 'vue' ? vue : imports[key], exports);
  return exports;
}

test('missing thumbnails share a host repair while explicit originals stay separate', async () => {
  const { createArtworkResources } = await load('../track-cover/services/artworkResources.ts', {
    '../../../../packages/plugin-contracts/src/artwork-remote.json': { serviceId: 'artwork' },
    '../../../platform/resources': { imageDisplaySource: x => x, isThumbnailResource: () => true, versionedImageSource: x => x },
    './sharedCoverImage': {},
  });
  const calls = [], closed = [];
  const service = createArtworkResources({ fiber: {}, effect() {}, remote: { $mount: async () => ({
    async open(args) { calls.push(args); return { id: calls.length, url: 'resource-' + calls.length }; },
    async close({ id }) { closed.push(id); },
  }) } });
  const artwork = 'http://mono-image.localhost/cover-thumbnails/test.jpg';
  const direct = await service.acquire(artwork, null, 7);
  assert.equal(calls.length, 0);
  const [a, b, hd] = await Promise.all([direct.retry(), direct.retry(), service.acquire(artwork, null, 7, true)]);
  assert.deepEqual(calls, [false, true].map(original => ({ artwork, original, trackId: 7 })));
  assert.equal(a.url, b.url);
  a.release();
  assert.deepEqual(closed, []);
  b.release();
  hd.release();
  assert.deepEqual(closed, [1, 2]);
});

test('folder grid retries missing thumbnails through the library panel and releases all four covers', async () => {
  const artwork = await load('../../composables/useArtworkResource.ts', {
    '../plugins/track-cover/services/artworkResources': { createArtworkResources: ctx => ctx.artwork },
  });
  const { useFolderCoverUrls } = await load('../folder-cover/composables/useFolderCoverUrls.ts', {
    '../../../composables/useArtworkResource': artwork,
  });
  const tracks = vue.ref([1, 2, 3, 4].map(id => ({ id, artwork: 'thumb-' + id })));
  let grid, component, released = 0;
  const { apply } = await load('./index.ts', {
    '../remote-client/vue': await load('../remote-client/vue.ts'),
    '../../composables/useArtworkResource': artwork,
    './LocalFolders.vue': { default: { setup() { grid = useFolderCoverUrls(tracks); return () => vue.h('div'); } } },
  });
  apply({
    effect: run => run(),
    artwork: { async acquire(url) { return { url, release() {}, retry: async () => { throw Error('No files.read'); } }; } },
    'mono.slots': { whenDeclared: (_, register) => register({ register: entry => { component = entry.component; } }) },
  });
  const renderer = vue.createRenderer({ createElement: () => ({}), insert() {}, remove() {}, patchProp() {}, parentNode() {} });
  const app = renderer.createApp({
    setup() {
      artwork.provideArtworkResources({
        async acquire(url, _, id) {
          return { url, release() {}, retry: async () => ({ url: 'original-' + id, release() { released++; } }) };
        },
      });
      return () => vue.h(component);
    },
  });
  app.mount({});
  await settle();
  assert.deepEqual(grid.visibleCovers.value, tracks.value.map(track => track.artwork));
  for (let i = 0; i < 4; i++) grid.handleCoverError(i);
  await settle();
  assert.deepEqual(grid.visibleCovers.value, ['original-1', 'original-2', 'original-3', 'original-4']);
  app.unmount();
  assert.equal(released, 4);
});
