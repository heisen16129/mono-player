import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import ts from 'typescript';

const url = code => 'data:text/javascript,' + encodeURIComponent(code);
const flush = () => new Promise(resolve => setImmediate(resolve));

test('positions the animated mesh above the cover and keeps it ticking when playing', async () => {
  const key = '__testAmllMesh';
  const reads = [], speeds = [], staticModes = [], children = [];
  const canvas = { style: { zIndex: '-1' }, classList: { add(name) { canvas.className = name; } } };
  let onChange;
  const core = {
    getElement: () => canvas,
    setFlowSpeed: v => speeds.push(v),
    setStaticMode: v => staticModes.push(v),
    async setAlbum(image) { core.cover = image.src; },
  };
  const data = { cover: 'cover', isPlaying: true, options: { speed: .2 } };
  globalThis[key] = { core, reads, connect: async () => ({
    onClose() {},
    async subscribe(topic, callback) {
      assert.equal(topic, 'lyrics.background.changed');
      onChange = callback;
      return { initial: data };
    },
  }) };
  const globals = new Map();
  function stub(name, value) { globals.set(name, globalThis[name]); globalThis[name] = value; }
  stub('document', { body: { append: value => children.push(value) },
    createElement: () => ({ setAttribute() {}, replaceChildren() {} }) });
  stub('window', { addEventListener() {} });
  stub('Image', class { async decode() {} });
  stub('matchMedia', () => ({ matches: false, addEventListener() {} }));
  try {
    const file = new URL('./main.ts', import.meta.url);
    const js = ts.transpileModule(readFileSync(file, 'utf8'), { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText;
    const code = js.replace("'@applemusic-like-lyrics/core'", JSON.stringify(url(
      'export const BackgroundRender={new:()=>globalThis.' + key + '.core}; export const MeshGradientRenderer={};')))
      .replace("'../../../src/plugin-host/isolated-page/connect'", JSON.stringify(url('export const connectPageHost=globalThis.' + key + '.connect;')))
      .replace("'../../../src/platform/images'", JSON.stringify(url('export const artworkUrlDataUrl=async source=>{globalThis.' + key + '.reads.push(source);return "data:image/jpeg;base64,AAAA"};')));
    await import(url(code));
    await flush();
    assert.equal(children[0].className, 'cover-fallback');
    assert.equal(children[1], canvas);
    assert.equal(canvas.style.zIndex, '1');
    assert.equal(canvas.className, 'amll-mesh');
    assert.equal(core.cover, 'data:image/jpeg;base64,AAAA');
    assert.equal(staticModes.at(-1), false);
    assert.equal(speeds.at(-1), .2);
    onChange({ ...data, options: { speed: 1.4 } });
    onChange({ ...data, isPlaying: false });
    assert.equal(speeds.at(-2), 1.4);
    assert.equal(staticModes.at(-1), true);
    assert.deepEqual(reads, ['cover']);
  } finally {
    for (const [name, value] of globals) globalThis[name] = value;
    delete globalThis[key];
  }
});
