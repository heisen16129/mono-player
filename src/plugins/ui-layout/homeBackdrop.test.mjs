import test from 'node:test';
import assert from 'node:assert/strict';
import ts from 'typescript';
import { readFile } from 'node:fs/promises';
const source = await readFile(new URL('./homeBackdrop.ts',import.meta.url),'utf8');
const js = ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext}}).outputText;
const { createHomeBackdropController, readHomeBackdropEffects } = await import('data:text/javascript,'+encodeURIComponent(js));
test('whole-window pages can send only two background switches, never their own content', () => {
  assert.deepEqual(readHomeBackdropEffects({lyrics:true,blur:false}),{lyrics:true,blur:false});
  for (const value of [null,[],{blur:1,lyrics:true},{blur:false,lyrics:false,url:'x'},{blur:false}]) {
    assert.throws(()=>readHomeBackdropEffects(value),{code:'INVALID_ARGUMENT'});
  }
});
test('closing the previous home page cannot clear a replacement page\'s background effects', () => {
  const changes=[];
  const apply=createHomeBackdropController(value=>changes.push(value));
  const a=Symbol(), b=Symbol();
  apply(a,{blur:true,lyrics:false});
  apply(b,{blur:false,lyrics:true});
  apply(a);
  assert.deepEqual(changes.at(-1),{blur:false,lyrics:true});
  assert.equal(changes.length,2);
  apply(b);
  assert.equal(changes.at(-1),undefined);
});
