import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import ts from 'typescript';

function compile(file) {
  return ts.transpileModule(readFileSync(new URL(file, import.meta.url), 'utf8'), {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
  }).outputText;
}
const url = code => 'data:text/javascript,' + encodeURIComponent(code);

test('a live stage reads lyrics once, then handles clock and track events without a polling timer', async () => {
  const key = '__appleLyricsHarness';
  const callbacks = new Map(), requests = [], timers = new Map();
  let updateTypography, updateConfig;
  const initial = { source: 'first', title: 'First', artist: '', album: '', cover: 'cover-one',
    currentTime: 0, duration: 100, isPlaying: true, typography: { glow: '#F50A0A', highlight: '#292929' }, activeLyricIndex: -1, lyricTimeOffset: 0, lines: [{ text: 'one', time: 0 }] };
  const mock = {
    watchConfig(callback) { updateConfig = callback; },
    started: undefined, dispose: undefined, ref: value => ({ value }),
    computed: getter => ({ get value() { return getter(); } }),
    connect: async () => ({
      close() {},
      async subscribe(topic, listener) {
        assert.equal(topic, 'lyrics.appearance.changed');
        updateTypography = listener;
        return { initial: initial.typography, close: async () => {} };
      },
      async request(method) {
        requests.push(method);
        if (method === 'host.describe') return { permissions: ['services.subscribe', 'playback.control'], methods: ['lyrics.parse', 'lyrics.resolveCurrent', 'lyrics.appearance.snapshot'] };
        if (method === 'lyrics.snapshot') return { ...initial };
        if (method === 'lyrics.parse') return { lines: [{ text: 'two', time: 1 }] };
        throw Error(method);
      },
      remote: {
        async $mount({ events }) {
          assert.deepEqual(events, ['advanced', 'clockChanged', 'coverChanged']);
          return {
            async $subscribe(topic, listener) { callbacks.set(topic, listener); return { close: async () => {}, done: new Promise(() => {}) }; },
            async readState() { return { currentPath: 'first', duration: 100, position: 0, isPlaying: true, speed: 1 }; },
          };
        },
      },
    }),
  };
  globalThis[key] = mock;
  const prev = globalThis.window;
  globalThis.window = { setTimeout(fn) { const key = timers.size + 1; timers.set(key, fn); return key; } };
  const prevDoc = globalThis.document;
  globalThis.document = { addEventListener() {}, removeEventListener() {}, hidden: false };
  const prevRaf = globalThis.requestAnimationFrame, prevCancel = globalThis.cancelAnimationFrame;
  globalThis.requestAnimationFrame = () => 1;
  globalThis.cancelAnimationFrame = () => {};
  try {
    const vue = url('const mock = globalThis.' + key + '; export const ref=mock.ref, shallowRef=mock.ref, computed=mock.computed, onMounted=f=>mock.started=f, onScopeDispose=f=>mock.dispose=f;');
    const conn = url('export const connectPageHost = globalThis.' + key + '.connect;');
    const config = url('export const createPluginConfig = () => ({watch: async listener => globalThis.__appleLyricsHarness.watchConfig(listener)});');
    const manifest = url('export default ' + readFileSync(new URL('../manifest.json', import.meta.url), 'utf8'));
    const code = compile('./useLyricsStage.ts').replace("'vue'", JSON.stringify(vue))
      .replace("'../../../src/plugin-host/isolated-page/connect'", JSON.stringify(conn))
      .replace("'../../../src/plugins/plugin-config/client'", JSON.stringify(config))
      .replace("'../manifest.json'", JSON.stringify(manifest)).replace("'./playbackTimeline'", JSON.stringify(url(compile('./playbackTimeline.ts'))));
    const { useLyricsStage } = await import(url(code));
    const stage = useLyricsStage();
    mock.started();
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(requests, ['host.describe', 'lyrics.snapshot']);
    assert.equal(stage.snapshot.value.cover, 'cover-one');
    assert.equal(timers.size, 0);
    assert.equal(stage.snapshot.value.typography.glow, '#F50A0A');
    assert.equal(stage.config.value.glowStrength, 100);
    updateConfig({ value: { glowStrength: 0 } });
    assert.equal(stage.config.value.glowStrength, 0);
    assert.equal(stage.config.value.showWordProgress, true);
    assert.equal(stage.snapshot.value.typography.glow, '#F50A0A');
    updateConfig({ value: { glowStrength: 37 } });
    assert.equal(stage.config.value.glowStrength, 37);
    updateTypography({ glow: '#292929', highlight: '#292929' });
    assert.equal(stage.snapshot.value.typography.glow, '#292929');
    assert.deepEqual(requests, ['host.describe', 'lyrics.snapshot']);
    assert.equal(timers.size, 0);
    callbacks.get('clockChanged')({ currentPath: 'first', position: 14, duration: 100, isPlaying: false, speed: 1.5 });
    assert.equal(stage.snapshot.value.isPlaying, false);
    assert.equal(stage.time.value, 14);
    assert.equal(stage.snapshot.value.cover, 'cover-one');
    assert.deepEqual(requests, ['host.describe', 'lyrics.snapshot']);
    callbacks.get('advanced')({ source: 'second', position: 0, track: { path: 'second', title: 'Second', lyrics: { lyrics: [{ content: '[00:01]two', format: 'lrc' }] } } });
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(stage.snapshot.value.title, 'Second');
    assert.deepEqual(stage.snapshot.value.lines, [{ text: 'two', time: 1 }]);
    assert.deepEqual(requests, ['host.describe', 'lyrics.snapshot', 'lyrics.parse']);
    assert.equal(timers.size, 1, 'one metadata refresh only after advancing');
    mock.dispose();
  } finally {
    delete globalThis[key]; globalThis.window = prev; globalThis.document = prevDoc;
    globalThis.requestAnimationFrame = prevRaf; globalThis.cancelAnimationFrame = prevCancel;
  }
});
