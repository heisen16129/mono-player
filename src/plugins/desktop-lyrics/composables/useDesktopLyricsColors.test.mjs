import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { setImmediate as settle } from 'node:timers/promises';
import test from 'node:test';
import ts from 'typescript';
import * as vue from 'vue';

async function load(file, imports) {
  const source = await readFile(new URL(file, import.meta.url), 'utf8');
  const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } });
  const module = { exports: {} };
  new Function('require', 'module', 'exports', outputText)(id => imports[id], module, module.exports);
  return module.exports;
}
const appearance = await load('../../lyrics-renderers/currentAppearance.ts', { './registry': { DEFAULT_LYRICS_RENDERER_ID: 'classic' } });
const cover = vue.ref('#456789');
const { useDesktopLyricsColors } = await load('./useDesktopLyricsColors.ts', {
  vue,
  '../../lyrics-renderers/currentAppearance': appearance,
  '../../../composables/useArtworkResource': { useArtworkResource: () => ({ url: vue.ref('cover') }) },
  '../../../composables/useArtworkDominantColor': { useArtworkDominantColor: (_url, enabled) => vue.computed(() => enabled() ? cover.value : '') },
});
const base = 'mono.lyrics-page-ui', selection = 'mono.lyrics-renderer';
const profile = id => 'mono.lyrics-appearance.' + id;
function fixture(read) {
  let listener, closed = false;
  const scope = vue.effectScope();
  const service = {
    read: async ({ namespace }) => read(namespace),
    async $subscribe(_, callback) {
      listener = callback;
      return { done: Promise.resolve(), async close() { closed = true; } };
    },
  };
  const view = scope.run(() => useDesktopLyricsColors({ remote: { 'mono.settings-host-service': service } }, vue.ref({ id: 1 })));
  return { view, change: namespace => listener({ namespace }), stop: () => scope.stop(), closed: () => closed };
}

test('desktop uses the active style and reacts to its colors, not to another style', async () => {
  const values = {
    [selection]: { rendererId: 'classic' },
    [base]: { useThemeLyricColor: false, lyricFontColor: '#ffffff', lyricHighlightColor: '#abcdef' },
    [profile('classic')]: { lyricHighlightColor: '#e57d06', lyricGlowColor: '#faa11e' },
    [profile('fan')]: { useThemeLyricColor: true, lyricHighlightColor: '', lyricGlowColor: '' },
  };
  const reads = [];
  const f = fixture(namespace => { reads.push(namespace); return values[namespace]; });
  try {
    await settle();
    assert.equal(f.view.lyricColor.value, '#e57d06');
    assert.equal(f.view.lyricGlowColor.value, '#faa11e');
    f.change(profile('fan'));
    await settle();
    assert.equal(reads.length, 3);
    values[profile('classic')].lyricHighlightColor = '#111aaa';
    f.change(profile('classic'));
    await settle();
    assert.equal(f.view.lyricColor.value, '#111aaa');
    values[selection].rendererId = 'fan';
    f.change(selection);
    await settle();
    assert.equal(f.view.lyricColor.value, '#456789');
    assert.equal(f.view.lyricGlowColor.value, '#456789');
  } finally { f.stop(); }
  assert.ok(f.closed());
});

test('a late profile read from a previous style cannot replace the new colors', async () => {
  let resolveClassic;
  const pendingClassic = new Promise(resolve => { resolveClassic = resolve; });
  let rendererId = 'classic';
  const f = fixture(namespace => {
    if (namespace === selection) return { rendererId };
    if (namespace === profile('classic')) return pendingClassic;
    if (namespace === profile('fan')) return { lyricHighlightColor: '#123456' };
    return {};
  });
  try {
    await settle();
    rendererId = 'fan';
    f.change(selection);
    await settle();
    resolveClassic({ lyricHighlightColor: '#654321' });
    await settle();
    assert.equal(f.view.lyricColor.value, '#123456');
  } finally { f.stop(); }
});

test('missing selection uses classic and legacy colors fill only unset values', async () => {
  const service = { read: async ({ namespace }) => namespace === selection ? {}
    : namespace === base ? { lyricFontColor: '#ffffff', lyricHighlightColor: '#112233' }
    : { font: 'system', backgroundMode: 'none', lyricHighlightColor: '' } };
  const result = await appearance.readCurrentLyricsAppearance(service);
  assert.equal(result.rendererId, 'classic');
  assert.equal(result.appearance.font, 'system');
  assert.equal(result.appearance.backgroundMode, 'none');
  assert.equal(appearance.resolveLyricsPalette(result.colors, '').highlight, '#ffffff');
});

test('each cover color works independently of the manually selected lyric color', async () => {
  const values = { useThemeLyricColor: false, lyricFontColor: '#ffffff', lyricHighlightColor: 'cover', lyricGlowColor: '#ff0000' };
  const f = fixture(namespace => namespace === profile('classic') ? values : {});
  try {
    await settle();
    assert.equal(f.view.lyricBaseColor.value, '#ffffff');
    assert.equal(f.view.lyricColor.value, '#456789');
    assert.equal(f.view.lyricGlowColor.value, '#ff0000');
    values.lyricHighlightColor = '#ff9900';
    values.lyricGlowColor = 'cover';
    f.change(profile('classic'));
    await settle();
    assert.equal(f.view.lyricColor.value, '#ff9900');
    assert.equal(f.view.lyricGlowColor.value, '#456789');
  } finally { f.stop(); }
});

test('cover mode falls back to the cover placeholder, not the manual lyric or highlight color', () => {
  const { resolveLyricsPalette } = appearance;
  assert.deepEqual(resolveLyricsPalette({
    useThemeLyricColor: false, lyricFontColor: '#ffffff', lyricHighlightColor: 'cover', lyricGlowColor: 'cover',
  }, ''), { base: '#ffffff', highlight: '#a9b8c8', glow: '#a9b8c8' });
  assert.deepEqual(resolveLyricsPalette({
    lyricFontColor: '#ffffff', lyricHighlightColor: '#ff9900', lyricGlowColor: '',
  }, '#345678'), { base: '#ffffff', highlight: '#ff9900', glow: '#ff9900' });
});
