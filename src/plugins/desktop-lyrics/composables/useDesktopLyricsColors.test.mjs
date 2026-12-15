import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { setTimeout as sleep } from 'node:timers/promises';
import test from 'node:test';
import ts from 'typescript';
import * as vue from 'vue';

async function load(file, imports = {}) {
  const source = await readFile(new URL(file, import.meta.url), 'utf8');
  const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } });
  const module = { exports: {} };
  new Function('require', 'module', 'exports', outputText)(id => {
    assert.ok(Object.hasOwn(imports, id), 'Unexpected dependency: ' + id);
    return imports[id];
  }, module, module.exports);
  return module.exports;
}

globalThis.window = new EventTarget();
globalThis.CSS = { supports: (_, input) => /^#[0-9a-f]{6}$/i.test(input) };
const appearance = await load('../../lyrics-renderers/currentAppearance.ts');
const channel = await load('../../lyrics-renderers/playbackPaletteChannel.ts');
const { useDesktopLyricsColors } = await load('./useDesktopLyricsColors.ts', {
  vue,
  '../../lyrics-renderers/currentAppearance': appearance,
  '../../lyrics-renderers/playbackPaletteChannel': channel,
});

async function until(check) {
  for (let i = 0; i < 100 && !check(); i++) await sleep(10);
  assert.ok(check(), 'Expected palette/interest did not arrive');
}

test('a desktop viewer starts the only producer without opening the main lyrics page', async () => {
  const cover = vue.ref('#ba68c8');
  const profile = vue.ref({ useThemeLyricColor: true });
  const mainOpen = vue.ref(false);
  const demands = [];
  const hydrateCalls = [];
  const { usePlaybackLyricsPalette } = await load('../../lyrics-page-ui/composables/usePlaybackLyricsPalette.ts', {
    vue,
    '../../../platform/host': { hostClient: { capabilities: { nativeWindows: true } } },
    '../../../plugin-host/ui/featureSettings': { loadSettingsGroups: async () => {} },
    '../../lyrics-renderers/composables/useLyricsAppearance': {
      lyricsAppearanceResolved: vue.ref(true), useLyricsAppearance: () => ({ hydrate: async () => {} }),
    },
    '../../lyrics-renderers/useSettings': { activeLyricsStyleId: vue.ref('classic') },
    '../../lyrics-renderers/playbackPaletteChannel': channel,
    '../../lyrics-renderers/composables/useLyricsColors': { useLyricsColors: (_, { enabled }) => {
      vue.watch(() => enabled(), value => demands.push(value), { immediate: true });
      const palette = vue.computed(() => appearance.resolveLyricsPalette(profile.value, enabled() ? cover.value : ''));
      return Object.fromEntries(['base', 'highlight', 'glow'].map(key => [key, vue.computed(() => palette.value[key])]));
    } },
  });
  // Mount reader first to exercise the publisher's restart/ready handshake.
  const reader = vue.effectScope(), producer = vue.effectScope();
  const desktop = reader.run(useDesktopLyricsColors);
  const palette = producer.run(() => usePlaybackLyricsPalette(() => mainOpen.value, async () => { hydrateCalls.push(true); }));
  try {
    await until(() => desktop.lyricColor.value === '#ba68c8');
    assert.equal(mainOpen.value, false);
    assert.equal(palette.value.highlight, desktop.lyricColor.value);
    assert.deepEqual(hydrateCalls, [true]);
    cover.value = '#456789';
    await until(() => desktop.lyricColor.value === '#456789');
    mainOpen.value = true;
    profile.value = { useThemeLyricColor: true, lyricHighlightColor: '#ff9900', lyricGlowColor: '#bb3344' };
    await until(() => desktop.lyricGlowColor.value === '#bb3344');
    assert.deepEqual(palette.value, { base: desktop.lyricBaseColor.value, highlight: desktop.lyricColor.value, glow: desktop.lyricGlowColor.value });
    assert.deepEqual(palette.value, { base: '#456789', highlight: '#ff9900', glow: '#bb3344' });
    reader.stop();
    mainOpen.value = false;
    await until(() => demands.at(-1) === false);
    assert.deepEqual(demands, [false, true, false]);
  } finally { reader.stop(); producer.stop(); }
});

test('fixed and cover colors use the same resolver with independent base, highlight and glow', () => {
  assert.deepEqual(appearance.resolveLyricsPalette({
    useThemeLyricColor: false, lyricFontColor: '#ffffff', lyricHighlightColor: 'cover', lyricGlowColor: 'cover',
  }, ''), { base: '#ffffff', highlight: '#a9b8c8', glow: '#a9b8c8' });
  assert.deepEqual(appearance.resolveLyricsPalette({
    lyricFontColor: '#ffffff', lyricHighlightColor: '#ff9900', lyricGlowColor: '',
  }, '#345678'), { base: '#ffffff', highlight: '#ff9900', glow: '#ff9900' });
});
