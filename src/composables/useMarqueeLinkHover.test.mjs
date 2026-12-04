import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import ts from 'typescript';
import * as vue from 'vue';

const source = await readFile(new URL('./useMarqueeLinkHover.ts', import.meta.url), 'utf8');
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
const module = { exports: {} };
new Function('require', 'module', 'exports', compiled)(() => vue, module, module.exports);

function classList() {
  const values = new Set();
  return { add: value => values.add(value), remove: value => values.delete(value), contains: value => values.has(value),
    toggle(value, enabled) { if (enabled) values.add(value); else values.delete(value); } };
}
function fixture(t, overflowing = true) {
  const frames = new Map(), calls = [], members = new Set();
  let sequence = 0, hit = null;
  const originalRequest = Object.getOwnPropertyDescriptor(globalThis, 'requestAnimationFrame');
  const originalCancel = Object.getOwnPropertyDescriptor(globalThis, 'cancelAnimationFrame');
  Object.defineProperty(globalThis, 'requestAnimationFrame', { configurable: true, value: callback => { const id = ++sequence; frames.set(id, callback); return id; } });
  Object.defineProperty(globalThis, 'cancelAnimationFrame', { configurable: true, value: id => frames.delete(id) });
  const root = { classList: classList(), contains: node => members.has(node),
    ownerDocument: { elementFromPoint(x, y) { calls.push([x, y]); return hit; } },
  };
  const link = name => {
    const node = { name, classList: classList(), closest: () => node };
    members.add(node); return node;
  };
  const first = link('Artist A'), second = link('Artist B'), duplicate = link('Artist A copy');
  const separator = { closest: () => null }; members.add(separator);
  let container = root;
  const scope = vue.effectScope();
  const hover = scope.run(() => module.exports.useMarqueeLinkHover(() => container, () => overflowing, '.artist-link'));
  function flush() { for (const [id, callback] of [...frames]) { frames.delete(id); callback(); } }
  t.after(() => {
    scope.stop();
    for (const [name, descriptor] of [['requestAnimationFrame', originalRequest], ['cancelAnimationFrame', originalCancel]]) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor); else delete globalThis[name];
    }
  });
  return { hover, root, first, second, duplicate, separator, frames, calls, flush, scope,
    hit: node => { hit = node; }, remove: () => { container = null; }, overflow: value => { overflowing = value; } };
}

test('stationary pointers highlight the artist moving underneath rather than the previous artist', t => {
  const f = fixture(t);
  f.hit(f.first); f.hover.updatePointer({ clientX: 80, clientY: 42 });
  assert.ok(f.first.classList.contains('is-hovered'));
  f.hit(f.second); f.flush();
  assert.ok(!f.first.classList.contains('is-hovered'));
  assert.ok(f.second.classList.contains('is-hovered'));
  assert.ok(f.root.classList.contains('has-hovered-link'));
  assert.deepEqual(f.calls, [[80, 42], [80, 42]]);
  assert.equal(f.frames.size, 1);
});

test('separators clear link styling and the hand cursor while the marquee continues', t => {
  const f = fixture(t);
  f.hit(f.first); f.hover.updatePointer({ clientX: 80, clientY: 42 });
  f.hit(f.separator); f.flush();
  assert.ok(!f.first.classList.contains('is-hovered'));
  assert.ok(!f.root.classList.contains('has-hovered-link'));
  assert.equal(f.frames.size, 1);
  f.hit(f.second); f.flush();
  assert.ok(f.second.classList.contains('is-hovered'));
});

test('looped copies receive hover individually when the text wraps around', t => {
  const f = fixture(t);
  f.hit(f.first); f.hover.updatePointer({ clientX: 80, clientY: 42 });
  f.hit(f.duplicate); f.flush();
  assert.ok(!f.first.classList.contains('is-hovered'));
  assert.ok(f.duplicate.classList.contains('is-hovered'));
});

test('static artist names update immediately without a continuous animation loop', t => {
  const f = fixture(t, false);
  f.hit(f.first); f.hover.updatePointer({ clientX: 80, clientY: 42 });
  assert.ok(f.first.classList.contains('is-hovered'));
  assert.equal(f.frames.size, 0);
  f.hit(f.second); f.hover.updatePointer({ clientX: 120, clientY: 42 });
  assert.ok(f.second.classList.contains('is-hovered'));
  assert.equal(f.frames.size, 0);
});

test('text changes refresh the hit target without accumulating frames', t => {
  const f = fixture(t);
  f.hover.refresh(); assert.equal(f.calls.length, 0);
  f.hit(f.first); f.hover.updatePointer({ clientX: 80, clientY: 42 });
  f.hit(f.second); f.hover.refresh(); f.hover.refresh();
  assert.ok(f.second.classList.contains('is-hovered'));
  assert.equal(f.frames.size, 1);
  f.overflow(false); f.flush();
  assert.equal(f.frames.size, 0);
});

test('leaving the area or disposing the component clears both styles and pending frames', t => {
  const f = fixture(t);
  f.hit(f.first); f.hover.updatePointer({ clientX: 80, clientY: 42 });
  f.hover.clear();
  assert.ok(!f.first.classList.contains('is-hovered'));
  assert.ok(!f.root.classList.contains('has-hovered-link'));
  assert.equal(f.frames.size, 0);
  f.hit(f.second); f.hover.updatePointer({ clientX: 80, clientY: 42 });
  f.scope.stop();
  assert.ok(!f.second.classList.contains('is-hovered'));
  assert.ok(!f.root.classList.contains('has-hovered-link'));
  assert.equal(f.frames.size, 0);
});

test('overlays and detached containers cannot leave an old artist highlighted', t => {
  const f = fixture(t);
  f.hit(f.first); f.hover.updatePointer({ clientX: 80, clientY: 42 });
  f.hit({ closest: () => f.second }); f.flush();
  assert.ok(!f.first.classList.contains('is-hovered'));
  assert.ok(!f.second.classList.contains('is-hovered'));
  assert.equal(f.frames.size, 0);
  f.hit(f.first); f.hover.refresh(); f.remove(); f.flush();
  assert.ok(!f.first.classList.contains('is-hovered'));
  assert.ok(!f.root.classList.contains('has-hovered-link'));
  assert.equal(f.frames.size, 0);
});
