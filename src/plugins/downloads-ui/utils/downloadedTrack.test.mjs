import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { setImmediate as settle } from 'node:timers/promises';
import * as vue from 'vue';
import ts from 'typescript';

async function load(file, imports = {}) {
  const source = await readFile(new URL(file, import.meta.url), 'utf8');
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const exports = {};
  new Function('require', 'exports', outputText)(key => key === 'vue' ? vue : imports[key], exports);
  return exports;
}

const { createDownloadTrack, downloadCoverLookup } = await load('./downloadedTrack.ts', {
  '../../../utils/path': await load('../../../utils/path.ts'),
  '../../../utils/hash': await load('../../../utils/hash.ts'),
  '../../../platform/resources': await load('../../../platform/resources.ts'),
});
const local = 'http://mono-image.localhost/cover-thumbnails/abc%2Ejpg?monoCoverVersion=123';
const web = '/api/mono/resource/page/abc?variant=thumbnail';
const item = { id: 'a', status: 'downloaded', filePath: 'D:/Music/A.flac', artwork: 'https://example.invalid/a.jpg' };

test('only completed downloads match cached desktop or Web library thumbnails by file path', () => {
  const find = downloadCoverLookup([
    { path: String.raw`\\?\D:\music\a.flac`, artwork: local },
    { path: 'D:/Music/B.flac', artwork: web },
    { path: 'D:/Music/C.flac', artwork: 'https://example.invalid/cover-thumbnails/a.jpg' },
  ]);
  assert.equal(find(createDownloadTrack(item).path), local);
  assert.equal(find('D:/music/b.flac'), web);
  assert.equal(find('D:/music/c.flac'), undefined);
  assert.equal(find(createDownloadTrack({ ...item, status: 'downloading' }).path), undefined);
});

test('visible download tries cache first, falls back once and follows a refreshed cache', async () => {
  const artwork = await load('../../../composables/useArtworkResource.ts');
  const thumbs = await load('../../track-cover/composables/useTrackCoverThumbUrl.ts', {
    '../../../composables/useArtworkResource': artwork,
  });
  const cached = vue.ref(local), visible = vue.ref(false), calls = [];
  let thumb;
  const renderer = vue.createRenderer({ createElement: () => ({}), insert() {}, remove() {}, patchProp() {}, parentNode() {} });
  const Child = { setup() {
    thumb = thumbs.useTrackCoverThumbUrl(createDownloadTrack(item), () => visible.value);
    return () => vue.h('div');
  } };
  const parent = renderer.createApp({ setup() {
    artwork.provideArtworkResources({ async acquire(url) {
      calls.push(url);
      return { url, release() {}, retry: () => assert.fail('must not rebuild thumbnails') };
    } });
    vue.provide(thumbs.cachedThumbnail, () => cached.value);
    return () => vue.h(Child);
  } });
  parent.mount({});
  assert.deepEqual(calls, []);
  visible.value = true;
  await settle();
  assert.deepEqual(calls, [local]);
  thumb.handleImageError();
  await settle();
  assert.deepEqual(calls, [local, item.artwork]);
  cached.value = web;
  await settle();
  assert.equal(thumb.coverUrl.value, web);
  parent.unmount();
});
