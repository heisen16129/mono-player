import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import * as vue from 'vue';

function load(path, imports = {}) {
  const code = ts.transpileModule(readFileSync(new URL(path, import.meta.url), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const module = { exports: {} };
  new Function('module', 'exports', 'require', code)(module, module.exports, name => {
    assert.ok(name in imports, `Unexpected import: ${name}`);
    return imports[name];
  });
  return module.exports;
}
const artists = load('../../../utils/artist.ts');
const identity = load('../../track-info/utils/identity.ts');
const lyrics = load('../../lyrics-parser/utils/trackLyrics.ts');

function fixture(t, artist) {
  const calls = [];
  const track = vue.ref({ id: 1, path: 'https://example.invalid/song.flac',
    title: '猴子说 (M&K Remix)', artist, artwork: 'https://example.invalid/cover.jpg',
    associatedLyrics: { lyrics: ['lrc', 'yrc', 'qrc', 'krc'].map(format => ({ format, content: `${format} content` })) } });
  const service = vue.shallowRef({
    saveLyrics: async request => { calls.push({ kind: 'lyrics', ...request }); },
    saveCover: async request => { calls.push({ kind: 'cover', ...request }); return { embeddedInTrack: false }; },
  });
  const { useLyricsDownload } = load('./useLyricsDownload.ts', {
    vue,
    '../../remote-client/useService': { usePluginService: () => service },
    '../../playback/useTrack': { usePlaybackTrack: () => ({ activeTrack: track }) },
    '../../notifications/composables/useNotifications': { useNotifications: () => ({ notify() {} }) },
    '../../../plugin-host/ui/featureSettings': { readSetting: () => 'D:\\music' },
    '../../../utils/artist': artists,
    '../../track-info/utils/identity': identity,
    '../../../utils/error': { getErrorMessage: String },
    '../../lyrics-parser/utils/trackLyrics': lyrics,
  });
  const scope = vue.effectScope();
  const actions = scope.run(useLyricsDownload);
  t.after(() => scope.stop());
  return { calls, track, ...actions };
}

test('all lyric formats and cover downloads send the same title and artist to the shared naming rule', async t => {
  const f = fixture(t, ['歌手甲&歌手乙', '歌手丙']);
  await f.downloadCover();
  for (const format of ['lrc', 'yrc', 'qrc', 'krc', 'txt']) await f.downloadLyrics(format);
  assert.equal(f.calls.length, 6);
  for (const request of f.calls) {
    assert.equal(request.title, f.track.value.title);
    assert.equal(request.artist, f.calls[0].artist);
    assert.equal(request.downloadDir, f.calls[0].downloadDir);
  }
  assert.deepEqual(f.calls.slice(1).map(request => request.format), ['lrc', 'yrc', 'qrc', 'krc', 'txt']);
});

test('single and missing artists use the same naming input for lyrics and covers', async t => {
  for (const artist of [['周杰伦'], [], null]) {
    const f = fixture(t, artist);
    await f.downloadCover();await f.downloadLyrics('lrc');
    assert.equal(f.calls.length, 2);
    assert.equal(f.calls[1].title, f.calls[0].title);
    assert.equal(f.calls[1].artist, f.calls[0].artist);
  }
});
