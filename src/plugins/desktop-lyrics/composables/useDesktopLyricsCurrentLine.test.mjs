import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import ts from 'typescript';
import { compileScript, parse } from '@vue/compiler-sfc';
import * as vue from 'vue';
import { renderToString } from 'vue/server-renderer';

async function load(path, imports) {
  let source = await readFile(new URL(path, import.meta.url), 'utf8');
  if (path.endsWith('.vue')) source = compileScript(parse(source).descriptor, { id: 'desktop-text', inlineTemplate: true }).content;
  const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } });
  const module = { exports: {} };
  new Function('require', 'module', 'exports', outputText)(id => imports[id], module, module.exports);
  return module.exports;
}
const highlight = await load('../../lyrics-renderers/composables/useLyricsHighlight.ts', { vue });
const { useDesktopLyricsCurrentLine } = await load('./useDesktopLyricsCurrentLine.ts', { vue, '../../lyrics-renderers/composables/useLyricsHighlight': highlight });
const { default: Text } = await load('../components/DesktopLyricsText.vue', { vue });
const line = {
  text: 'First second', time: 1,
  words: [{ text: 'First ', time: 1, duration: 1 }, { text: 'second', time: 2, duration: 1 }],
};

test('floating lyrics use word timing, seek backward, then fall back to an untimed word row', async () => {
  const time = vue.ref(2.5);
  const renderer = vue.createRenderer({ createElement: () => ({}), insert() {}, remove() {}, patchProp() {} });
  let desktop;
  const app = renderer.createApp({ setup() {
    desktop = useDesktopLyricsCurrentLine({
      activeTrack: vue.ref({ title: 'Song' }), currentTime: time, lyricLines: vue.ref([line, { text: 'Whole line', time: 4 }]),
      isLoading: vue.ref(false), isPlaying: vue.ref(false), speed: vue.ref(1), floating: vue.ref(true),
    });
    return () => vue.h('main');
  } });
  const markup = () => renderToString(vue.createSSRApp({ render: () => vue.h(Text, {
    lyric: desktop.currentLyric.value, words: desktop.currentWords.value, wordProgress: desktop.wordProgress.value,
  }) }));
  app.mount({});
  try {
    assert.deepEqual(desktop.wordProgress.value, ['100%', '50%']);
    assert.match(await markup(), /--desktop-word-progress:50%/);
    time.value = 1.25;
    await vue.nextTick();
    assert.deepEqual(desktop.wordProgress.value, ['25%', '0%']);
    time.value = 4;
    await vue.nextTick();
    assert.deepEqual(desktop.wordProgress.value, []);
    assert.match(await markup(), /Whole line/);
    assert.doesNotMatch(await markup(), /desktop-word-progress/);
  } finally { app.unmount(); }
});
