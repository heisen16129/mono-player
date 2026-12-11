import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import ts from 'typescript';
import * as vue from 'vue';

const source = await readFile(new URL('./useTrackTableVirtualScroll.ts', import.meta.url), 'utf8');
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
const scrollSource = await readFile(new URL('../../../composables/useFixedDurationScroll.ts', import.meta.url), 'utf8');
const scrollCompiled = ts.transpileModule(scrollSource, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
function target() {
  const listeners = new Map();
  return { listeners, addEventListener(name, listener) { listeners.set(name, listener); },
    removeEventListener(name) { listeners.delete(name); }, emit(name) { listeners.get(name)?.(); } };
}
function fixture(t, { internal = false, documentScroll = false, count = 652, offset = 0 } = {}) {
  let now = 0;
  const tracks = vue.shallowRef(Array.from({ length: count }, (_, index) => ({ id: index + 1 })));
  const rowHeight = vue.ref(44), mounts = [], cleanups = [], frames = new Map(), observers = [];
  const scroller = vue.markRaw({ ...target(), overflowY: documentScroll ? 'visible' : 'auto', parentElement: null,
    get scrollHeight() { return offset + (tracks.value.length + 1) * rowHeight.value; },
    scrollTop: 0, clientTop: 2, clientHeight: 440, getBoundingClientRect: () => ({ top: 200 }) });
  const root = documentScroll ? scroller : { scrollTop: 0 };
  const window = { ...target(), innerHeight: 440, scrollTo: input => scroller.scrollTo(input), matchMedia: () => ({ matches: false }) };
  const table = internal ? scroller : { overflowY: 'visible', parentElement: scroller };
  const body = vue.markRaw({ parentElement: table, getBoundingClientRect: () => ({
    top: (documentScroll ? 0 : 202) + offset + rowHeight.value - scroller.scrollTop,
  }) });
  const scrolls = [];
  scroller.scrollTo = input => {
    scrolls.push(input);
    scroller.scrollTop = Math.max(0, Math.min(input.top, offset + (tracks.value.length + 1) * rowHeight.value - scroller.clientHeight));
    (documentScroll ? window : scroller).emit('scroll');
  };
  const globals = { window, document: { scrollingElement: root },
    performance: { now: () => now },
    getComputedStyle: element => ({ overflowY: element.overflowY }),
    requestAnimationFrame: callback => { const id = Math.random(); frames.set(id, callback); return id; },
    cancelAnimationFrame: id => frames.delete(id),
    ResizeObserver: class {
      constructor(callback) { this.callback = callback; this.elements = new Set(); observers.push(this); }
      observe(element) { this.elements.add(element); }
      disconnect() { this.elements.clear(); }
    },
  };
  const original = Object.fromEntries(Object.keys(globals).map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  for (const [key, value] of Object.entries(globals)) Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
  const module = { exports: {} };
  const vueHooks = { ...vue,
    onMounted: callback => mounts.push(callback), onScopeDispose: callback => cleanups.push(callback),
  };
  const scrollModule = { exports: {} };
  new Function('require', 'module', 'exports', scrollCompiled)(() => vueHooks, scrollModule, scrollModule.exports);
  new Function('require', 'module', 'exports', compiled)(name => name === 'vue' ? vueHooks : scrollModule.exports, module, module.exports);
  const scope = vue.effectScope();
  const state = scope.run(() => module.exports.useTrackTableVirtualScroll({ tracks, rowHeight }));
  state.setRowsElement(body);
  mounts.forEach(callback => callback());
  function flush(time = now) { now = time; for (const [id, callback] of [...frames]) { frames.delete(id); callback(now); } }
  function dispose() { cleanups.splice(0).forEach(callback => callback()); scope.stop(); }
  t.after(() => {
    dispose();
    for (const [key, descriptor] of Object.entries(original)) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor); else delete globalThis[key];
    }
  });
  function check() {
    const rendered = state.visibleTracks.value;
    assert.ok(rendered.length <= Math.ceil(scroller.clientHeight / rowHeight.value) + 18);
    assert.equal(state.paddingTop.value + rendered.length * rowHeight.value + state.paddingBottom.value, tracks.value.length * rowHeight.value);
    assert.deepEqual(rendered, tracks.value.slice(state.startIndex.value, state.startIndex.value + rendered.length));
    const firstVisible = Math.max(0, scroller.scrollTop - offset - rowHeight.value);
    assert.ok(state.paddingTop.value <= firstVisible);
    assert.ok(state.paddingTop.value + rendered.length * rowHeight.value >= Math.min(tracks.value.length * rowHeight.value, firstVisible + scroller.clientHeight - rowHeight.value));
  }
  return { state, tracks, rowHeight, scroller, window, scrolls, frames, observers, flush, dispose, check };
}

for (const internal of [false, true]) {
  test(`${internal ? 'internal table' : 'external compatibility'} scroll keeps a bounded set of rows and the full height`, t => {
    const f = fixture(t, { internal });
    f.check();
    for (const top of [4400, 22000, 0, 652 * 44]) {
      f.scroller.scrollTo({ top }); f.flush(); f.check();
    }
    assert.equal(f.state.visibleTracks.value.at(-1).id, 652);
    assert.equal(f.tracks.value.length, 652);
  });
}

test('100,000 songs do not cause row accumulation while scrolling', t => {
  const f = fixture(t, { count: 100_000 });
  for (const index of [0, 100, 1000, 30_000, 99_999, 0]) {
    f.scroller.scrollTo({ top: index * 44 }); f.flush(); f.check();
  }
});

test('locating a distant song uses its global offset without rendering all preceding songs', async t => {
  const f = fixture(t, { offset: 120 });
  await f.state.scrollToTrack(652); f.flush(800); f.flush(); f.check();
  assert.equal(f.state.visibleTracks.value.at(-1).id, 652);
  assert.equal(f.scrolls.at(-1).behavior, 'instant');
  const before = f.scrolls.length;
  await f.state.scrollToTrack(-1);
  assert.equal(f.scrolls.length, before);
});

test('metadata changes and appended results retain position; a narrower search resets it', async t => {
  const f = fixture(t);
  f.scroller.scrollTo({ top: 22_000 }); f.flush();
  f.tracks.value = f.tracks.value.map(track => ({ ...track, title: 'updated' }));
  await vue.nextTick();
  assert.equal(f.scroller.scrollTop, 22_000);
  f.tracks.value = [...f.tracks.value, { id: 653 }];
  await vue.nextTick(); f.check();
  assert.equal(f.scroller.scrollTop, 22_000);
  f.tracks.value = f.tracks.value.slice(0, 3);
  await vue.nextTick(); f.flush(); f.check();
  assert.equal(f.scroller.scrollTop, 0);
  assert.equal(f.state.startIndex.value, 0);
  f.tracks.value = [];
  await vue.nextTick();
  assert.equal(f.state.visibleTracks.value.length, 0);
  assert.equal(f.state.paddingBottom.value, 0);
});

test('viewport resize and row height changes recompute the rendered window', async t => {
  const f = fixture(t);
  const before = f.state.visibleTracks.value.length;
  f.scroller.clientHeight = 880;
  f.observers[0].callback(); f.flush(); f.check();
  assert.ok(f.state.visibleTracks.value.length > before);
  f.rowHeight.value = 40;
  await vue.nextTick(); f.flush(); f.check();
});

test('document scrolling works when the table has no element scroll container', t => {
  const f = fixture(t, { documentScroll: true });
  f.scroller.scrollTo({ top: 10_000 }); f.flush(); f.check();
  assert.ok(f.state.startIndex.value > 0);
});

test('a document-scrolling table can locate a distant song with the fixed animation', async t => {
  const f = fixture(t, { documentScroll: true });
  await f.state.scrollToTrack(652);
  f.flush(400); f.flush(); f.check();
  assert.notEqual(f.state.visibleTracks.value.at(-1).id, 652);
  f.flush(800); f.flush(); f.check();
  assert.equal(f.state.visibleTracks.value.at(-1).id, 652);
});

test('replacing the collection during a locate cancels the old destination', async t => {
  const f = fixture(t);
  await f.state.scrollToTrack(652);
  f.flush(500); f.flush();
  f.tracks.value = f.tracks.value.slice(0, 3);
  await vue.nextTick();
  f.flush(800); f.flush();
  assert.equal(f.scroller.scrollTop, 0);
  f.check();
});

test('unmount releases listeners, resize observers, and the pending frame', t => {
  const f = fixture(t);
  f.scroller.emit('scroll');
  assert.equal(f.frames.size, 1);
  f.dispose();
  assert.equal(f.frames.size, 0);
  assert.equal(f.scroller.listeners.size, 0);
  assert.equal(f.window.listeners.size, 0);
  assert.equal(f.observers[0].elements.size, 0);
});

test('814-track queue keeps global indices and locates tracks outside its 390px viewport', async t => {
  const f = fixture(t, { internal: true, count: 814, offset: 8 - 48 });
  f.rowHeight.value = 48;
  f.scroller.clientHeight = 390;
  await vue.nextTick();
  f.flush();
  assert.equal(f.state.startIndex.value, 0);
  assert.ok(f.state.visibleTracks.value.length <= 17);
  await f.state.scrollToTrack(501);
  f.flush(800);
  f.flush();
  f.check();
  assert.equal(f.scroller.scrollTop, 8 + 500 * 48 - (390 - 48) / 2);
  assert.equal(f.state.visibleTracks.value[500 - f.state.startIndex.value].id, 501);
  f.scroller.scrollTo({ top: f.scroller.scrollHeight });
  f.flush();
  f.check();
  assert.equal(f.state.visibleTracks.value.at(-1).id, 814);
  assert.equal(f.tracks.value.length, 814);
  f.dispose();
  assert.equal(f.scroller.listeners.size, 0);
  await t.test('reopening creates a fresh viewport', child => {
    const reopened = fixture(child, { internal: true, count: 814 });
    assert.equal(reopened.state.visibleTracks.value[0].id, 1);
  });
});
