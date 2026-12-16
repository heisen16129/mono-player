import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import ts from 'typescript';

const source = await readFile(new URL('./windowPlaylist.ts', import.meta.url), 'utf8');
const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext } });
const { bindWindowPlaylist } = await import('data:text/javascript,' + encodeURIComponent(outputText));

test('playlist picker opens the host track only after a refresh, with all three permissions', async () => {
  const track = { id: 3, path: '/music/song.flac' };
  let live = true, available = true, permissions = [], refresh = async () => { calls.push('refresh'); };
  const calls = [];
  const dispatch = bindWindowPlaylist({
    available: () => available,
    findTrack: id => id === track.id ? track : undefined,
    refresh: () => refresh(),
    open: track => calls.push(track),
  })(async () => ({ permissions }), () => live);
  const open = params => dispatch({ method: 'page.playlist.open', params });
  const query = () => dispatch({ method: 'page.playlist.available', params: {} });
  assert.equal(await query(), false);
  await assert.rejects(open({ trackId: 3 }), { code: 'PERMISSION_DENIED' });
  permissions = ['library.read', 'playlists.read', 'playlists.write'];
  assert.equal(await query(), true);
  await assert.rejects(open({ trackId: 3, path: 'untrusted' }), { code: 'INVALID_ARGUMENT' });
  await assert.rejects(open({ trackId: 0 }), { code: 'INVALID_ARGUMENT' });
  await assert.rejects(open({ trackId: 1 }), { code: 'NOT_FOUND' });
  assert.equal(await open({ trackId: 3 }), null);
  available = false;
  assert.equal(await query(), false);
  await assert.rejects(open({ trackId: 3 }), { code: 'NOT_FOUND' });
  available = true;
  refresh = async () => { throw new Error('could not load playlists'); };
  await assert.rejects(open({ trackId: 3 }), /could not load playlists/);
  let finish;
  refresh = () => new Promise(resolve => { finish = resolve; });
  const pending = open({ trackId: 3 });
  await Promise.resolve();
  live = false;
  finish();
  await assert.rejects(pending, { code: 'PLUGIN_DISABLED' });
  assert.deepEqual(calls, ['refresh', track]);
});
