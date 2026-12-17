import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import ts from 'typescript';
import { parse, compileScript } from '@vue/compiler-sfc';
import * as vue from 'vue';

async function component(file, imports) {
  const source = await readFile(new URL(file, import.meta.url), 'utf8');
  const compiled = compileScript(parse(source).descriptor, { id: file, inlineTemplate: true }).content;
  const { outputText } = ts.transpileModule(compiled, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const module = { exports: {} };
  new Function('require', 'module', 'exports', outputText)(id => id === 'vue' ? vue : imports[id], module, module.exports);
  return module.exports.default;
}
const widget = render => ({ __esModule: true, default: vue.defineComponent({ setup: (_, { slots }) => () => render(slots) }) });
const stage = await component('./LyricsStage.vue', {
  './LyricsCoverPanel.vue': widget(() => vue.h('div', { 'data-cover': '' })),
  './LyricsPanel.vue': widget(() => vue.h('div', { 'data-panel': '' })),
});
const preview = await component('./ClassicLyricsPreview.vue', { './LyricsStage.vue': { __esModule: true, default: stage } });
const noop = () => {};
const actual = await component('../ClassicRenderer.vue', {
  './components/LyricsStage.vue': { __esModule: true, default: stage },
  './components/LyricsHeaderBar.vue': widget(() => vue.h('header')),
  './components/LyricsRendererSurface.vue': widget(slots => vue.h('main', [slots.header?.(), slots.default?.()])),
  './useInteractions': { useRendererInteractions: () => ({
    activeLyricIndex: vue.ref(0), coverUrl: vue.ref('album'), scrollThumbTop: vue.ref(0),
    isLyricsListScrolling: vue.ref(false), lyricWordProgress: () => '0%', setLyricsPanelRef: noop,
    syncLyricsToCurrentTime: noop,
  }) },
});
const make = type => ({ type, children: [], attrs: {}, parent: null });
const renderer = vue.createRenderer({
  createElement: make, createText: () => make('text'), createComment: () => make('comment'),
  parentNode: node => node.parent,
  nextSibling: node => node.parent?.children[node.parent.children.indexOf(node) + 1] ?? null,
  insert(node, parent, anchor) {
    node.parent = parent;
    const at = anchor ? parent.children.indexOf(anchor) : -1;
    if (at < 0) parent.children.push(node); else parent.children.splice(at, 0, node);
  },
  remove(node) { if (node.parent) node.parent.children.splice(node.parent.children.indexOf(node), 1); },
  patchProp(node, key, _, value) { node.attrs[key] = value; },
  setText() {}, setElementText() {},
});
const find = (node, predicate) => predicate(node) ? node : node.children.map(child => find(child, predicate)).find(Boolean);
for (const [view, unit] of [['preview', preview], ['player', actual], ['wall lyrics', actual]]) {
  test(view + ' updates cover and lyric fading without remounting lyrics', async () => {
    const root = make('root');
    const config = vue.ref({});
    const source = () => ({ cover: 'album', activeLyricIndex: 0, currentTime: 0, lyricTimeOffset: 0, lines: [{ text: 'demo', time: 0 }] });
    const app = renderer.createApp({ render: () => vue.h(unit, view === 'preview'
      ? { config: config.value, readPreview: source }
      : { context: { config: config.value, isOpen: true, backgroundOnly: view === 'wall lyrics', background: { windowOpacity: 1 }, lines: [{ text: 'demo', time: 0 }],
        isPlayerDockHidden: false, isLyricSyncOpen: false, isLoading: false, emptyMessage: '', label: 'lyrics', loadingText: '' } }) });
    app.mount(root);
    const cover = () => find(root, node => Object.hasOwn(node.attrs, 'data-cover'));
    const panel = () => find(root, node => Object.hasOwn(node.attrs, 'data-panel'));
    const initialPanel = panel();
    try {
      assert.ok(cover());
      config.value = { showCover: false };
      await vue.nextTick();
      assert.equal(cover(), undefined);
      assert.ok(find(root, node => String(node.attrs.class).includes('without-cover')));
      assert.equal(panel(), initialPanel);
      config.value = { showCover: true };
      await vue.nextTick();
      assert.ok(cover());
      const fade = () => find(root, node => node.attrs.style?.['--lyrics-fade-scale'] !== undefined).attrs.style['--lyrics-fade-scale'];
      assert.equal(fade(), 1);
      config.value = { lyricFadeStrength: 39 };
      await vue.nextTick();
      assert.equal(fade(), 0.5);
      config.value = { fadeInactiveLyrics: false, lyricFadeStrength: 39 };
      await vue.nextTick();
      assert.equal(fade(), 0);
      assert.equal(panel(), initialPanel);
      config.value = { fadeInactiveLyrics: true, lyricFadeStrength: 39 };
      await vue.nextTick();
      assert.equal(fade(), 0.5);
    } finally { app.unmount(); }
  });
}
