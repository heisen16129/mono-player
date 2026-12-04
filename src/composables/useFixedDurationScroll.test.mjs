import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import ts from 'typescript';

const source = await readFile(new URL('./useFixedDurationScroll.ts', import.meta.url), 'utf8');
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;

function fixture(t, start = 0, reducedMotion = false) {
  let now = 0, sequence = 0;
  const frames = new Map(), listeners = new Map(), cleanups = [];
  const scroller = {
    scrollTop: start, scrollHeight: 20_000, clientHeight: 400, clientTop: 2,
    getBoundingClientRect: () => ({ top: 100 }),
    scrollTo({ top, behavior }) { assert.equal(behavior, 'instant'); this.scrollTop = top; },
    addEventListener(name, callback) { listeners.set(name, callback); },
    removeEventListener(name) { listeners.delete(name); },
  };
  const globals = {
    window: { matchMedia: () => ({ matches: reducedMotion }) },
    performance: { now: () => now },
    requestAnimationFrame: callback => { const id = ++sequence; frames.set(id, callback); return id; },
    cancelAnimationFrame: id => frames.delete(id),
  };
  const original = Object.fromEntries(Object.keys(globals).map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  for (const [key, value] of Object.entries(globals)) Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
  const module = { exports: {} };
  new Function('require', 'module', 'exports', compiled)(() => ({ onScopeDispose: callback => cleanups.push(callback) }), module, module.exports);
  const animation = module.exports.useFixedDurationScroll();
  const dispose = () => cleanups.forEach(callback => callback());
  t.after(() => {
    dispose();
    for (const [key, descriptor] of Object.entries(original)) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor); else delete globalThis[key];
    }
  });
  function advance(time) {
    now = time;
    for (const [id, callback] of [...frames]) { frames.delete(id); callback(now); }
  }
  return { ...animation, scroller, frames, listeners, advance, dispose };
}

for (const [start, target] of [[0, 50], [0, 15_000], [15_000, 0], [500, 450]]) {
  test(`locating from ${start} to ${target} takes the same 0.8 seconds`, t => {
    const f = fixture(t, start);
    f.scrollTo(f.scroller, target);
    f.advance(400);
    assert.ok(f.scroller.scrollTop > Math.min(start, target));
    assert.ok(f.scroller.scrollTop < Math.max(start, target));
    f.advance(790);
    assert.notEqual(f.scroller.scrollTop, target);
    f.advance(800);
    assert.equal(f.scroller.scrollTop, target);
    assert.equal(f.frames.size, 0);
    assert.equal(f.listeners.size, 0);
  });
}

test('a new locate starts at the current position and replaces the previous destination', t => {
  const f = fixture(t);
  f.scrollTo(f.scroller, 10_000); f.advance(500);
  const current = f.scroller.scrollTop;
  f.scrollTo(f.scroller, 100);
  assert.equal(f.scroller.scrollTop, current);
  assert.equal(f.frames.size, 1);
  f.advance(1290);
  assert.notEqual(f.scroller.scrollTop, 100);
  f.advance(1300);
  assert.equal(f.scroller.scrollTop, 100);
});

for (const event of ['wheel', 'pointerdown', 'keydown']) {
  test(`${event} lets the user interrupt positioning`, t => {
    const f = fixture(t);
    f.scrollTo(f.scroller, 10_000); f.advance(500);
    f.listeners.get(event)();
    f.scroller.scrollTop = 123;
    f.advance(800);
    assert.equal(f.scroller.scrollTop, 123);
    assert.equal(f.frames.size, 0);
    assert.equal(f.listeners.size, 0);
  });
}

test('centering uses the list viewport and clamps items at both ends', t => {
  const f = fixture(t, 1000);
  f.scrollIntoView(f.scroller, { getBoundingClientRect: () => ({ top: 300, height: 48 }) });
  f.advance(800);
  assert.equal(f.scroller.scrollTop, 1022);
  f.scrollTo(f.scroller, -200); f.advance(1600);
  assert.equal(f.scroller.scrollTop, 0);
  f.scrollTo(f.scroller, 30_000); f.advance(2400);
  assert.equal(f.scroller.scrollTop, 19_600);
});

test('unmount cancels pending frames and releases input listeners', t => {
  const f = fixture(t);
  f.scrollTo(f.scroller, 10_000);
  f.dispose(); f.advance(800);
  assert.equal(f.scroller.scrollTop, 0);
  assert.equal(f.frames.size, 0);
  assert.equal(f.listeners.size, 0);
});

test('reduced motion locates immediately without scheduling animation', t => {
  const f = fixture(t, 0, true);
  f.scrollTo(f.scroller, 1000);
  assert.equal(f.scroller.scrollTop, 1000);
  assert.equal(f.frames.size, 0);
  assert.equal(f.listeners.size, 0);
});
