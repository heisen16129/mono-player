import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import ts from 'typescript';
import { computed, reactive, shallowRef, ref } from 'vue';

const text = await readFile(new URL('./store.ts', import.meta.url), 'utf8');
const source = ts.createSourceFile('store.ts', text, ts.ScriptTarget.Latest, true);
const declaration = source.statements.filter(ts.isVariableStatement)
  .flatMap(statement => [...statement.declarationList.declarations])
  .find(item => item.name.getText(source) === 'displayPlayerPosition');
const expression = ts.transpileModule(`module.exports = ${declaration.initializer.getText(source)};`, {
  compilerOptions: { module: ts.ModuleKind.CommonJS },
}).outputText;

function progress(player, seeking = false) {
  const module = { exports: {} };
  new Function('module', 'exports', 'computed', 'state', 'pendingSeek', 'positionNow', 'positionSampleAt', expression)(
    module, module.exports, computed,
    reactive({ player: { position: 0, duration: 210, is_playing: true, current_song: { id: 1 }, ...player } }),
    shallowRef(seeking ? { expiresAt: Infinity } : undefined), ref(2000), 0,
  );
  return module.exports.value;
}

test('accepted command without confirmed device progress does not interpolate', () => {
  assert.equal(progress({ progress_confirmed: false }), 0);
  assert.equal(progress({ progress_confirmed: false, position: 90, speed: 2 }), 90);
});

test('confirmed playback advances at the playback speed', () => {
  assert.equal(progress({ progress_confirmed: true, position: 2 }), 4);
  assert.equal(progress({ progress_confirmed: true, position: 90, speed: 2 }), 94);
});

test('pause, live streams, and pending seeks keep their existing frozen positions', () => {
  assert.equal(progress({ progress_confirmed: true, position: 8, is_playing: false }), 8);
  assert.equal(progress({ progress_confirmed: true, position: 8, current_song: { is_live: true } }), 8);
  assert.equal(progress({ progress_confirmed: true, position: 40 }, true), 40);
});
