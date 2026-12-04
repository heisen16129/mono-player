import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import ts from 'typescript';
import * as vue from 'vue';

const code = ts.transpileModule(await readFile(new URL('./store.ts', import.meta.url), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;

function fixture(t, player = {}) {
  let resolve, reject;
  const request = new Promise((yes, no) => { resolve = yes; reject = no; });
  let status = player;
  const api = { post: () => request, get: async () => status, query: () => '', messageOf: error => error.message };
  const module = { exports: {} };
  new Function('module', 'exports', 'require', code)(module, module.exports, name => {
    if (name === 'vue') return vue;
    if (name === './api') return api;
    if (name === './mono') return {};
    throw Error(`Unexpected import ${name}`);
  });
  const store = module.exports;
  Object.assign(store.state, { currentAccountId: 'account', currentDeviceId: 'device', player });
  t.after(() => store.disposeStore());
  return { ...store, resolve(next) { status = next; resolve(); }, reject };
}

test('buffering spans command preparation and speaker startup, then ends on confirmed playback', async t => {
  const f = fixture(t, { state: 'paused', is_playing: false });
  const command = f.playerCommand('/player/play');
  assert.equal(f.playerBuffering.value, true);
  f.resolve({ state: 'playing', is_playing: true, progress_confirmed: false });
  await command;
  assert.equal(f.state.playerBusy, false);
  assert.equal(f.playerBuffering.value, true);
  Object.assign(f.state.player, { progress_confirmed: true, position: 2 });
  assert.equal(f.playerBuffering.value, false);
});

test('new songs, resume, track changes, seeks, and speed changes show preparation immediately', async t => {
  for (const [path, body, playing] of [
    ['/player/play', {}, false], ['/player/play', { start_position: 'resume' }, false],
    ['/player/next', {}, true], ['/player/previous', {}, true], ['/player/toggle', {}, false],
    ['/player/seek', { position: 90 }, true], ['/player/speed', { speed: 2 }, true],
  ]) {
    const f = fixture(t, { is_playing: playing, progress_confirmed: true });
    const command = f.playerCommand(path, body);
    assert.equal(f.playerBuffering.value, true, path);
    f.resolve({ state: 'playing', is_playing: true, progress_confirmed: true });
    await command;
    assert.equal(f.playerBuffering.value, false, path);
  }
});

test('pause and play-mode commands do not show a buffering indicator', async t => {
  for (const path of ['/player/toggle', '/player/pause', '/player/mode']) {
    const f = fixture(t, { state: 'playing', is_playing: true, progress_confirmed: true });
    const command = f.playerCommand(path);
    assert.equal(f.playerBuffering.value, false, path);
    f.resolve({ state: 'paused', is_playing: false });
    await command;
    assert.equal(f.playerBuffering.value, false, path);
  }
});

test('failed startup releases the loading state so playback can be retried', async t => {
  const f = fixture(t, { state: 'paused', is_playing: false });
  const command = f.playerCommand('/player/toggle');
  assert.equal(f.playerBuffering.value, true);
  f.reject(Error('Speaker unavailable'));
  await assert.rejects(command, /Speaker unavailable/);
  assert.equal(f.playerBuffering.value, false);
  assert.equal(f.state.playerBusy, false);
});

test('paused, stopped, and older statuses do not look like pending playback', t => {
  const f = fixture(t);
  for (const player of [
    {}, { state: 'paused', is_playing: false, progress_confirmed: false },
    { state: 'stopped', is_playing: false, progress_confirmed: false },
    { state: 'playing', is_playing: true },
  ]) {
    f.state.player = player;
    assert.equal(f.playerBuffering.value, false);
  }
});
