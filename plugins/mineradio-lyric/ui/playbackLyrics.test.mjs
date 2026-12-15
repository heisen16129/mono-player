import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { mergeTrackSnapshot, readNewTrackLyrics, stageFallbackTitle } from './trackLyrics.mjs';
import { toLyrics } from './lyrics.mjs';

const initial = { source: '/old', title: 'Old', lines: [{ time: 0, text: 'old' }] };
const raw = { format: 'lrc', content: '[00:00]new' };
const next = { source: '/new', track: { title: 'New', lyrics: { lyrics: [raw] } }, position: 0 };

async function launch() {
  const shown = [], calls = [], events = new Map(), pending = [];
  let push, ready;
  const subscribed = new Promise(resolve => { ready = resolve; });
  const client = {
    request(method, params, options) {
      calls.push({ method, params });
      if (method === 'host.describe') return Promise.resolve({
        permissions: ['services.subscribe'],
        methods: ['lyrics.content.changed', 'lyrics.resolveCurrent', 'lyrics.parse'],
      });
      if (method === 'lyrics.parse') return new Promise(resolve => pending.push({ signal: options.signal, resolve }));
      throw new Error('Unexpected request: ' + method);
    },
    subscribe(topic, cb) {
      assert.equal(topic, 'lyrics.content.changed');
      push = cb;
      return Promise.resolve({ initial, close: async () => {} });
    },
    remote: { $mount: async () => ({
      readState: async () => ({ currentPath: '/old', position: 0, isPlaying: true }),
      $subscribe: async (topic, callback) => {
        events.set(topic, callback);
        if (events.size === 3) ready();
        return { close: async () => {}, done: Promise.resolve() };
      },
    }) },
  };
  const runtime = { update: value => shown.push(value), setPlayback() {}, configure() {}, dispose() {} };
  const code = readFileSync(new URL('./main.js', import.meta.url), 'utf8')
    .replaceAll('import.meta.url', JSON.stringify(import.meta.url))
    .replace(/^import .*;\r?$/gm, '')
    .replace(/const \[\{ default: startRuntime \}, \{ default: markup \}\] = await Promise\.all\(\[[\s\S]*?\]\);/,
      "const startRuntime = () => runtimeStub, markup = '';");
  vm.runInNewContext(code, {
    AbortController, setTimeout, console, requestAnimationFrame() {}, window: { addEventListener() {} },
    MutationObserver: class { observe() {} disconnect() {} },
    document: { querySelector: () => ({}), body: { classList: { toggle() {}, add() {} }, insertAdjacentHTML() {} } },
    connectPageHost: async () => client, manifest: { configSchema: { fields: { preset: { options: [] } } } },
    createPluginConfig: () => ({ watch: async () => async () => {} }),
    runtimeStub: runtime, toLyrics, readNewTrackLyrics, stageFallbackTitle, mergeTrackSnapshot,
  });
  await subscribed;
  return { shown, calls, pending, advanced: events.get('advanced'), push };
}

const flush = () => new Promise(resolve => setImmediate(resolve));

test('new host uses raw lyrics immediately on advanced, before any content push', async () => {
  const { calls, shown, pending, advanced, push } = await launch();
  advanced(next);
  assert.equal(shown.at(-1).source, '/new');
  assert.deepEqual(calls.map(call => call.method), ['host.describe', 'lyrics.parse']);
  assert.equal(calls[1].params.content, raw.content);
  assert.equal(calls[1].params.format, raw.format);
  push(initial);
  assert.equal(shown.at(-1).source, '/new');
  pending[0].resolve({ lines: [{ time: 0, text: 'new' }] });
  await flush();
  assert.equal(shown.at(-1).lines[0].text, 'new');
  push({ source: '/new', title: 'New', lines: [], lyricsPending: true, typography: { highlight: 'red' } });
  assert.equal(shown.at(-1).lines[0].text, 'new');
  assert.equal(shown.at(-1).typography.highlight, 'red');
  const alreadyRendered = shown.at(-1).lyrics;
  push({ source: '/new', title: 'New', lines: [{ text: 'new', time: 0 }] });
  assert.equal(shown.at(-1).lyrics, alreadyRendered, 'equivalent host lyrics must not restart 3D preparation');

  push({ source: '/new', title: 'New', lines: [{ time: 0, text: 'edited' }] });
  assert.equal(shown.at(-1).lines[0].text, 'edited');
  push({ source: '/new', title: 'New', lines: [], lyricsPending: false });
  assert.equal(shown.at(-1).lines.length, 0, 'a real host edit may remove lyrics after the handoff');
});

test('rapid switch aborts old parse and rejects its late result', async () => {
  const { shown, pending, advanced } = await launch();
  advanced(next);
  advanced({ ...next, source: '/third', track: { ...next.track, title: 'Third' } });
  assert.equal(pending[0].signal.aborted, true);
  pending[0].resolve({ lines: [{ time: 0, text: 'stale' }] });
  await flush();
  assert.equal(shown.at(-1).source, '/third');
  assert.equal(shown.at(-1).lines.length, 0);
  pending[1].resolve({ lines: [{ time: 0, text: 'third' }] });
  await flush();
  assert.equal(shown.at(-1).lines[0].text, 'third');
});
