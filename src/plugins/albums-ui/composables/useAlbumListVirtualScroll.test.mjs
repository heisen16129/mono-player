import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import ts from 'typescript';
import * as vue from 'vue';

function compile(source) {
  return ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
}
const source = compile(await readFile(new URL('./useAlbumListVirtualScroll.ts', import.meta.url), 'utf8'));
const scrollSource = compile(await readFile(new URL('../../../composables/useFixedDurationScroll.ts', import.meta.url), 'utf8'));
const viewStateModule = { exports: {} };
new Function('require', 'module', 'exports', compile(await readFile(new URL('../state.ts', import.meta.url), 'utf8')))(() => vue, viewStateModule, viewStateModule.exports);

async function fixture(t, count = 300, initialName = 'Album 0', options = {}) {
  const albums = vue.shallowRef(Array.from({ length: count }, (_, index) => ({ name: `Album ${index}`, count: 1, tracks: [] })));
  const viewState = viewStateModule.exports.createAlbumViewState(() => {});
  viewState.selectedName.value = initialName;
  viewState.scrollTop.value = options.scrollTop ?? 0;
  if (options.locateName) viewState.open(options.locateName);
  const selected = viewState.selectedName, mounts = [], cleanups = [], frames = new Map(), observers = [], scrolls = [];
  const listeners = new Map();
  let now = 0, nextFrame = 0;
  const scroller = vue.markRaw({
    scrollTop: 0, clientHeight: 500,
    get scrollHeight() { return Math.max(0, albums.value.length * 50 - 2); },
    addEventListener(name, listener) { listeners.set(name, listener); },
    removeEventListener(name) { listeners.delete(name); },
    scrollTo(input) {
      scrolls.push(input);
      this.scrollTop = Math.max(0, Math.min(input.top, this.scrollHeight - this.clientHeight));
      listeners.get('scroll')?.();
    },
  });
  const globals = {
    window: { matchMedia: () => ({ matches: false }) }, performance: { now: () => now },
    requestAnimationFrame(callback) { const id = ++nextFrame; frames.set(id, callback); return id; },
    cancelAnimationFrame: id => frames.delete(id),
    ResizeObserver: class {
      constructor(callback) { this.callback = callback; this.elements = new Set(); observers.push(this); }
      observe(element) { this.elements.add(element); }
      disconnect() { this.elements.clear(); }
    },
  };
  const originals = Object.fromEntries(Object.keys(globals).map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  for (const [key, value] of Object.entries(globals)) Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
  const hooks = { ...vue, onMounted: callback => mounts.push(callback), onScopeDispose: callback => cleanups.push(callback) };
  const scrollModule = { exports: {} }, module = { exports: {} };
  new Function('require', 'module', 'exports', scrollSource)(() => hooks, scrollModule, scrollModule.exports);
  new Function('require', 'module', 'exports', source)(name => name === 'vue' ? hooks : scrollModule.exports, module, module.exports);
  const scope = vue.effectScope();
  const state = scope.run(() => module.exports.useAlbumListVirtualScroll(() => albums.value, viewState));
  const initialCount = state.visibleAlbums.value.length;
  state.setAlbumList(scroller);
  mounts.forEach(callback => callback());
  function flush(time = now) {
    now = time;
    for (const [id, callback] of [...frames]) { frames.delete(id); callback(now); }
  }
  function dispose() { cleanups.splice(0).forEach(callback => callback()); scope.stop(); }
  t.after(() => {
    dispose();
    for (const [key, descriptor] of Object.entries(originals)) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor); else delete globalThis[key];
    }
  });
  function check() {
    const rendered = state.visibleAlbums.value, style = state.listStyle.value;
    const top = Number.parseFloat(style.paddingTop), bottom = Number.parseFloat(style.paddingBottom);
    assert.ok(rendered.length <= Math.ceil(scroller.clientHeight / 50) + 17);
    assert.equal(top + rendered.length * 48 + Math.max(0, rendered.length - 1) * 2 + bottom, scroller.scrollHeight);
    assert.deepEqual(rendered, albums.value.slice(top / 50, albums.value.length - bottom / 50));
    assert.ok(top <= scroller.scrollTop);
    assert.ok(top + rendered.length * 50 >= Math.min(scroller.scrollHeight, scroller.scrollTop + scroller.clientHeight));
  }
  await vue.nextTick();
  return { albums, selected, viewState, state, initialCount, scroller, scrolls, listeners, observers, frames, flush, check, dispose };
}

test('300 albums render a bounded window with the original row height and spacing', async t => {
  const f = await fixture(t);
  assert.ok(f.initialCount <= 20);
  assert.equal(f.state.listStyle.value['--album-row-height'], '48px');
  assert.equal(f.state.listStyle.value['--album-row-gap'], '2px');
  for (const top of [0, 5000, 14_998, 0]) {
    f.scroller.scrollTo({ top }); f.flush(); await vue.nextTick(); f.check();
  }
  assert.equal(f.albums.value.length, 300);
});

test('100,000 albums remain bounded when jumping to the end and back', async t => {
  const f = await fixture(t, 100_000);
  for (const top of [4_999_998, 50_000, 0]) {
    f.scroller.scrollTo({ top }); f.flush(); await vue.nextTick(); f.check();
    if (top === 4_999_998) assert.equal(f.state.visibleAlbums.value.at(-1).name, 'Album 99999');
  }
});

test('opening the album page and selecting a visible album do not recenter the list', async t => {
  const f = await fixture(t, 300, 'Album 200');
  assert.ok(!f.state.visibleAlbums.value.some(album => album.name === 'Album 200'));
  f.flush(800); f.flush(); await vue.nextTick(); f.check();
  assert.equal(f.scroller.scrollTop, 0);
  assert.equal(f.scrolls.length, 0);
  f.selected.value = 'Album 8'; await vue.nextTick(); await vue.nextTick();
  f.flush(1600); f.flush(); await vue.nextTick();
  assert.equal(f.scroller.scrollTop, 0);
  assert.equal(f.scrolls.length, 0);
});

test('opening the page restores its browsing position without locating the remembered selection', async t => {
  const f = await fixture(t, 300, 'Album 200', { scrollTop: 5000 });
  assert.equal(f.scroller.scrollTop, 5000);
  f.flush(800); f.flush(); await vue.nextTick(); f.check();
  assert.equal(f.scroller.scrollTop, 5000);
  assert.ok(!f.state.visibleAlbums.value.some(album => album.name === 'Album 200'));
  f.scroller.scrollTop = 7000;
  f.dispose();
  assert.equal(f.viewState.scrollTop.value, 7000);
});

test('explicit album links locate in 800 ms, including repeated links to the same album', async t => {
  const f = await fixture(t, 300, 'Album 200', { locateName: 'Album 200' });
  f.flush(400); f.flush(); await vue.nextTick(); f.check();
  assert.ok(f.scroller.scrollTop > 0 && f.scroller.scrollTop < 9774);
  f.flush(800); f.flush(); await vue.nextTick(); f.check();
  assert.equal(f.scroller.scrollTop, 9774);
  assert.ok(f.state.visibleAlbums.value.some(album => album.name === 'Album 200'));
  assert.equal(f.viewState.locateRequest.value, null);
  f.scroller.scrollTo({ top: 0 }); f.flush(); await vue.nextTick();
  f.viewState.open('Album 200'); await vue.nextTick(); await vue.nextTick();
  f.flush(1600); f.flush(); await vue.nextTick(); f.check();
  assert.equal(f.scroller.scrollTop, 9774);
  f.viewState.open('Album 20'); await vue.nextTick(); await vue.nextTick();
  f.flush(2400); f.flush(); await vue.nextTick(); f.check();
  assert.equal(f.scroller.scrollTop, 774);
});

test('an explicit request waits for album data rather than being consumed during loading', async t => {
  const f = await fixture(t, 0, 'Album 200', { locateName: 'Album 200' });
  assert.equal(f.viewState.locateRequest.value.name, 'Album 200');
  f.albums.value = Array.from({ length: 300 }, (_, index) => ({ name: `Album ${index}`, count: 1, tracks: [] }));
  await vue.nextTick(); await vue.nextTick();
  f.flush(800); f.flush(); await vue.nextTick(); f.check();
  assert.equal(f.scroller.scrollTop, 9774);
  assert.equal(f.viewState.locateRequest.value, null);
});

test('a plain page entry cancels a queued locate and keeps the current selection and position', async t => {
  const f = await fixture(t);
  f.scroller.scrollTo({ top: 5000 }); f.flush(); await vue.nextTick();
  f.viewState.open('Album 200');
  f.viewState.show();
  await vue.nextTick(); await vue.nextTick(); f.flush(800); f.flush();
  assert.equal(f.viewState.locateRequest.value, null);
  assert.equal(f.selected.value, 'Album 200');
  assert.equal(f.scroller.scrollTop, 5000);
});

test('metadata updates preserve position, filtering cancels a pending locate, and empty lists have zero height', async t => {
  const f = await fixture(t);
  f.scroller.scrollTo({ top: 5000 }); f.flush(); await vue.nextTick();
  f.albums.value = f.albums.value.map(album => ({ ...album, count: 2 }));
  await vue.nextTick(); f.check();
  assert.equal(f.scroller.scrollTop, 5000);
  f.viewState.open('Album 250'); await vue.nextTick(); await vue.nextTick();
  f.flush(400); f.flush(); await vue.nextTick();
  f.albums.value = f.albums.value.slice(0, 3);
  await vue.nextTick(); f.flush(800); f.flush(); await vue.nextTick(); f.check();
  assert.equal(f.scroller.scrollTop, 0);
  f.albums.value = []; await vue.nextTick(); f.check();
  assert.equal(f.state.visibleAlbums.value.length, 0);
});

test('resizing the sidebar updates the visible window', async t => {
  const f = await fixture(t), before = f.state.visibleAlbums.value.length;
  f.scroller.clientHeight = 1000;
  f.observers[0].callback(); f.flush(); await vue.nextTick(); f.check();
  assert.ok(f.state.visibleAlbums.value.length > before);
});

test('unmount releases scroll listeners, resize observation and animation frames', async t => {
  const f = await fixture(t, 300, 'Album 200', { locateName: 'Album 200' });
  f.scroller.scrollTo({ top: 100 });
  assert.ok(f.frames.size > 0);
  f.dispose();
  assert.equal(f.listeners.size, 0);
  assert.equal(f.observers[0].elements.size, 0);
  assert.equal(f.frames.size, 0);
});
