import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import ts from 'typescript';
import * as vue from 'vue';

async function compile(file) {
  return ts.transpileModule(await readFile(new URL(file, import.meta.url), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
}
function evaluate(code, imports) {
  const module = { exports: {} };
  new Function('require', 'module', 'exports', code)(imports, module, module.exports);
  return module.exports;
}
const paths = evaluate(await compile('../../../utils/path.ts'), () => { throw Error('Unexpected path import'); });
const sources = evaluate(await compile('../../playback/utils/queueSource.ts'), () => paths);
const code = await compile('./useTrackTableActions.ts');
const startCode = await compile('../../playback/startTracks.ts');
const playbackCode = await compile('../../playback/useTrackPlayback.ts');
function fixture(t) {
  const tracks = vue.shallowRef([]), current = vue.shallowRef(null), selected = vue.shallowRef(null);
  const played = [], replacements = [], queuePlays = [], located = [], prepared = [], mode = vue.ref('shuffle');
  let queue = null;
  const player = {
    error: null, settings: { seamlessPlayback: false, crossfadePlayback: false },
    requirePlayback: () => ({
      readQueue: async () => ({ tracks: [], playbackMode: mode.value }),
      current: { getSnapshot: () => ({ queue }) },
      startQueue: async request => { played.push(request); },
      replaceQueue: async request => { replacements.push(request); assert.ok(queuePlays.length >= replacements.length); queue = { tracks: request.tracks, playbackMode: request.playbackMode }; },
      play: async request => { queuePlays.push(request); },
      reportError: error => { throw Error(String(error)); },
    }),
  };
  const start = evaluate(startCode, name => name.endsWith('/featureSettings')
    ? { readSetting: () => false }
    : { beginPreparingPlayback: track => { prepared.push(track); } });
  const playback = evaluate(playbackCode, name => {
    if (name === 'vue') return vue;
    if (name.endsWith('/stores/player')) return { usePlayerStore: () => player };
    if (name === './startTracks') return start;
    if (name === './preparing') return {
      beginPreparingPlayback: track => { prepared.push(track); },
      clearPreparingPlayback: () => {},
    };
    if (name.endsWith('/featureSettings')) return { readSetting: () => false };
    return { isRemoteTrack: track => /^(https?:|plugin:)/.test(track.path), isPlaybackRequestReplacedError: () => false, normalizePlaybackErrorMessage: String };
  });
  const { useTrackTableActions } = evaluate(code, name => {
    if (name === 'vue') return vue;
    if (name.endsWith('/useTrack')) return { usePlaybackTrack: () => ({ currentPlaybackTrack: current, activeTrack: selected }) };
    if (name.endsWith('/useTrackPlayback')) return playback;
    return sources;
  });
  const scope = vue.effectScope();
  const actions = scope.run(() => useTrackTableActions(tracks, async id => { located.push(id); }));
  t.after(() => scope.stop());
  return { tracks, current, selected, played, replacements, queuePlays, located, prepared, mode, actions };
}
const track = (id, path = `d:/music/${id}.mp3`) => ({ id, path });

test('play all forwards the full collection and shuffle mode without forcing the first song', async t => {
  const f = fixture(t);
  f.tracks.value = [track(0, ''), track(1), track(2)];
  assert.equal(f.actions.getActionState().canPlayAll, true);
  await f.actions.playAll();
  assert.deepEqual(f.played[0].tracks.map(item => item.id), [1, 2]);
  assert.equal(f.played[0].requestedSource, null);
  assert.equal(f.played[0].playbackMode, 'shuffle');
  assert.equal(f.prepared[0], null);
});

test('switching albums or artists uses the new collection on the next click', async t => {
  const f = fixture(t);
  f.tracks.value = [track(1), track(2)];
  await f.actions.playAll();
  f.tracks.value = [track(3)];
  await f.actions.playAll();
  assert.deepEqual(f.played.map(item => item.tracks.map(song => song.id)), [[1, 2], [3]]);
});

test('empty and unplayable collections disable play all without starting playback', async t => {
  const f = fixture(t);
  for (const tracks of [[], [track(0, '')]]) {
    f.tracks.value = tracks;
    assert.equal(f.actions.getActionState().canPlayAll, false);
    await f.actions.playAll();
  }
  assert.equal(f.played.length, 0);
});

test('locate matches the playing source and scrolls to its ID in this list', async t => {
  const f = fixture(t);
  f.tracks.value = [track(1), track(2, 'd:/music/two.mp3')];
  f.current.value = track(999, 'D:\\MUSIC\\TWO.MP3');
  assert.equal(f.actions.getActionState().canLocateCurrentTrack, true);
  await f.actions.locateCurrentTrack();
  assert.deepEqual(f.located, [2]);
});

test('a selected row or a playing song outside the collection does not enable locate', async t => {
  const f = fixture(t);
  f.tracks.value = [track(1)];
  f.selected.value = track(1);
  assert.equal(f.actions.getActionState().canLocateCurrentTrack, false);
  f.current.value = track(1, 'd:/other/1.mp3');
  assert.equal(f.actions.getActionState().canLocateCurrentTrack, false);
  await f.actions.locateCurrentTrack();
  assert.equal(f.located.length, 0);
});

test('local row playback plays the selected track before replacing a different queue', async t => {
  const f = fixture(t);
  f.tracks.value = Array.from({ length: 652 }, (_, index) => track(index + 1));
  await f.actions.playTrack(f.tracks.value[651]);
  assert.equal(f.played.length, 0);
  assert.equal(f.replacements[0].tracks.length, 652);
  assert.deepEqual(f.queuePlays[0], { track: f.tracks.value[651] });
  await f.actions.playTrack(f.tracks.value[0]);
  assert.equal(f.replacements.length, 1);
  const changed = [...f.tracks.value];
  changed[326] = track(1000);
  f.tracks.value = changed;
  await f.actions.playTrack(changed[0]);
  assert.equal(f.replacements.length, 2);
  await f.actions.playAll();
  assert.equal(f.played[0].requestedSource, null);
  assert.equal(f.played[0].tracks.length, 652);
});

test('online row playback sends the selected track and only replaces a different queue', async t => {
  const f = fixture(t);
  const online = { ...track(1, 'plugin://provider/song'), sourceProviderId: 'provider', sourceId: 'song', sourceRaw: { rawId: 42 } };
  f.tracks.value = [online, track(2)];
  await f.actions.playTrack(online);
  await f.actions.playTrack(online);
  assert.deepEqual(f.queuePlays, [{ track: online }, { track: online }]);
  assert.equal(f.replacements.length, 1);
  assert.equal(f.played.length, 0);
});

test('play all respects each current playback mode and reads changes on the next click', async t => {
  const f = fixture(t);
  f.tracks.value = [track(1), track(2)];
  for (const mode of ['shuffle', 'repeat', 'fixed', 'order', 'once']) {
    f.mode.value = mode;
    await f.actions.playAll();
    assert.equal(f.played.at(-1).playbackMode, mode);
    assert.equal(f.played.at(-1).requestedSource, null);
    assert.equal(f.prepared.at(-1)?.id ?? null, mode === 'shuffle' ? null : 1);
  }
});
