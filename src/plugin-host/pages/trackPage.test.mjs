import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import ts from 'typescript';
const source = await readFile(new URL('./trackPage.ts', import.meta.url), 'utf8');
const { outputText } = ts.transpileModule(source, {compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}});
const { bindTrackPage, trackPagePermissions } = await import('data:text/javascript,' + encodeURIComponent(outputText));
function fixture(permissions = trackPagePermissions) {
  const played = [], searches = [], covers = [], seen = [];
  const item = { id: 7, title: 'Song', artist: ['Artist'], path: 'D:/private/song.flac', artwork: 'native:private', lyrics: 'private' };
  let live = true;
  const dispatch = bindTrackPage(async request => {
    seen.push(request);
    return request.method === 'host.describe' ? { permissions } : 'original';
  }, {
    tracks: () => [item], query: () => '', current: () => item, revision: () => 10,
    search: value => searches.push(value),
    cover: async track => { covers.push(track.id); return 'data:image/jpeg;base64,YQ=='; },
    play: async track => { played.push(track?.id ?? null); },
  }, () => live);
  return { request: (method, params = {}) => dispatch({ apiVersion: 2, requestId: 'page-1', method, params }),
    played, searches, covers, seen, close: () => { live = false; } };
}
test('valid session reads only public page fields and asks native permission using empty params', async () => {
  const f = fixture();
  const page = await f.request('library.page.read', { offset: 0, count: 25 });
  assert.deepEqual(page.tracks, [{ id: 7, title: 'Song', artist: 'Artist' }]);
  assert.deepEqual(f.seen[0].params, {});
  assert.equal(await f.request('library.page.locate'), 0);
  assert.equal(await f.request('library.page.state'), 10);
  assert.equal(await f.request('config.get'), 'original');
});
test('generic page permission does not grant track operations on its own', async () => {
  const allowed = fixture(['ui.page.replace', ...trackPagePermissions.slice(1)]);
  assert.equal(await allowed.request('library.page.locate'), 0);
  const denied = fixture(['ui.page.replace']);
  await assert.rejects(denied.request('library.page.read', { offset: 0, count: 1 }), { code: 'PERMISSION_DENIED' });
});
test('rejects missing opt-in permission, invalid bounds, arbitrary paths and closed sessions', async () => {
  const denied = fixture(trackPagePermissions.filter(permission => permission !== 'ui.library-page.replace'));
  await assert.rejects(denied.request('library.page.play', { id: 7 }), { code: 'PERMISSION_DENIED' });
  const f = fixture();
  await assert.rejects(f.request('library.page.read', { offset: 0, count: 121 }), { code: 'INVALID_ARGUMENT' });
  await assert.rejects(f.request('library.page.play', { id: 99 }), { code: 'NOT_FOUND' });
  await assert.rejects(f.request('library.page.covers', { ids: ['D:/private/song.flac'] }), { code: 'INVALID_ARGUMENT' });
  f.close();
  await assert.rejects(f.request('library.page.search', { query: 'test' }), { code: 'PLUGIN_DISABLED' });
  assert.deepEqual(f.played, []);
});
test('returns a bounded artwork result and invokes existing playback and search', async () => {
  const f = fixture();
  const result = await f.request('library.page.covers', { ids: [7, 7, 9] });
  assert.deepEqual(result, [{ id:7, url:'data:image/jpeg;base64,YQ==' }, { id:9, url:null }]);
  await f.request('library.page.play', { id: 7 });
  await f.request('library.page.play', { id: null });
  await f.request('library.page.search', { query: 'Search' });
  assert.deepEqual(f.played, [7, null]);
  assert.deepEqual(f.searches, ['Search']);
  assert.deepEqual(f.covers, [7]);
});
