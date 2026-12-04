import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import ts from 'typescript';
import * as vue from 'vue';

function compile(source) {
  return ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
}
const hoverCode = compile(await readFile(new URL('../../../composables/useMarqueeLinkHover.ts', import.meta.url), 'utf8'));
const code = compile(await readFile(new URL('./useTrackArtistMarquee.ts', import.meta.url), 'utf8'));
const hoverModule = { exports: {} }, module = { exports: {} };
new Function('require', 'module', 'exports', hoverCode)(() => vue, hoverModule, hoverModule.exports);
new Function('require', 'module', 'exports', code)(name => name === 'vue' ? vue : hoverModule.exports, module, module.exports);

async function fixture(t, width = 400) {
  const names = vue.shallowRef(['Artist A', 'Artist B']), frames = new Map(), observers = [];
  let sequence = 0;
  const root = vue.markRaw({ clientWidth: 180, classList: { remove() {}, toggle() {} }, closest: () => null, contains: node => node === root,
    ownerDocument: { elementFromPoint: () => root } });
  const text = vue.markRaw({ scrollWidth: width });
  const globals = {
    requestAnimationFrame(callback) { const id = ++sequence; frames.set(id, callback); return id; },
    cancelAnimationFrame: id => frames.delete(id),
    ResizeObserver: class {
      constructor(callback) { this.callback = callback; this.elements = new Set(); observers.push(this); }
      observe(node) { this.elements.add(node); }
      disconnect() { this.elements.clear(); }
    },
  };
  const originals = Object.fromEntries(Object.keys(globals).map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  for (const [key, value] of Object.entries(globals)) Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
  const scope = vue.effectScope();
  const state = scope.run(() => module.exports.useTrackArtistMarquee(() => names.value));
  state.setContainer(root); state.setText(text);
  t.after(() => {
    scope.stop();
    for (const [key, descriptor] of Object.entries(originals)) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor); else delete globalThis[key];
    }
  });
  function flush() { for (const [id, callback] of [...frames]) { frames.delete(id); callback(); } }
  async function settle() { await vue.nextTick(); await vue.nextTick(); }
  await settle();
  return { state, root, text, names, frames, observers, scope, flush, settle,
    enter: () => state.start({ clientX: 80, clientY: 20 }) };
}

test('artist cells do not create resize observers or frame loops before hovering', async t => {
  const f = await fixture(t);
  assert.equal(f.state.overflowing.value, false);
  assert.equal(f.observers.length, 0);
  assert.equal(f.frames.size, 0);
});

test('hovering long artists uses a seamless copy distance and the playback bar speed of 35 pixels per second', async t => {
  const f = await fixture(t);
  f.enter(); await f.settle();
  assert.equal(f.state.overflowing.value, true);
  assert.equal(f.state.marqueeStyle.value['--track-artist-marquee-distance'], '436px');
  assert.equal(Number.parseFloat(f.state.marqueeStyle.value['--track-artist-marquee-duration']), 436 / 35);
  assert.equal(f.frames.size, 1);
  assert.deepEqual(f.observers[0].elements, new Set([f.root, f.text]));
});

test('short artist text and one-pixel rounding differences do not start scrolling', async t => {
  const f = await fixture(t, 181);
  f.enter(); await f.settle();
  assert.equal(f.state.overflowing.value, false);
  assert.equal(f.frames.size, 0);
});

test('resizing during hover remeasures overflow and stops unnecessary frame work', async t => {
  const f = await fixture(t);
  f.enter(); await f.settle();
  f.root.clientWidth = 500;
  f.observers[0].callback(); await f.settle();
  assert.equal(f.state.overflowing.value, false);
  assert.equal(f.frames.size, 0);
});

test('a virtualized cell reused for another song measures the new artist text', async t => {
  const f = await fixture(t);
  f.enter(); await f.settle();
  f.text.scrollWidth = 60;
  f.names.value = ['New artist']; await f.settle();
  assert.equal(f.state.overflowing.value, false);
  assert.equal(f.state.marqueeStyle.value['--track-artist-marquee-distance'], '96px');
  assert.equal(f.frames.size, 0);
});

test('leaving and unmounting disconnect observation and cancel hover frames', async t => {
  const f = await fixture(t);
  f.enter(); await f.settle(); f.state.stop();
  assert.equal(f.frames.size, 0);
  assert.equal(f.observers[0].elements.size, 0);
  f.enter(); await f.settle();
  assert.equal(f.observers.length, 1);
  f.scope.stop();
  assert.equal(f.frames.size, 0);
  assert.equal(f.observers[0].elements.size, 0);
});
