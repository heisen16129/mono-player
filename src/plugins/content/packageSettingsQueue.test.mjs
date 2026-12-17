
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import ts from 'typescript';

const source = name => readFile(new URL(name, import.meta.url), 'utf8');
const {outputText} = ts.transpileModule(await source('./packageSettingsQueue.ts'), {compilerOptions:{module:ts.ModuleKind.ESNext}});
const {createPackageSettingsQueue} = await import('data:text/javascript,'+encodeURIComponent(outputText));
const snapshot = (value, revision=0) => ({valid:true,packageRevision:'package',revision,value});

test('serializes two rapid field changes and keeps both user selections', async () => {
  const queue = createPackageSettingsQueue();
  let config = snapshot({finite:false, tilt:true, other:27});
  let release, firstWrite;
  const blocked=new Promise(r=>{release=r});
  const firstSeen=new Promise(r=>{firstWrite=r});
  const events=[];
  const access={
    read:async()=>config,
    write:async (current,next)=>{
      events.push([current.revision,next]);
      if(current.revision===0){firstWrite();await blocked;}
      config=snapshot(next,current.revision+1);
      return config;
    },
  };
  const a=queue(access,'finite',true);
  const b=queue(access,'tilt',false);
  await firstSeen;
  assert.deepEqual(events,[[0,{finite:true,tilt:true,other:27}]]);
  release(); await a; await b;
  assert.deepEqual(events,[[0,{finite:true,tilt:true,other:27}],[1,{finite:true,tilt:false,other:27}]]);
});

test('retries conflicts with fresh values; one failed field does not prevent the next', async () => {
  const queue=createPackageSettingsQueue();
  let config=snapshot({a:false,b:false,c:1});
  let writes=0;
  const access={
    read:async()=>config,
    write:async(current,next)=>{
      writes++;
      if(writes===1){config=snapshot({...config.value,c:9},1);throw {code:'CONFLICT'};}
      if(writes===2)throw Error('unavailable');
      assert.equal(current.revision,1);
      return config=snapshot(next,2);
    },
  };
  const failed=queue(access,'a',true), next=queue(access,'b',true);
  await assert.rejects(failed,/unavailable/);
  assert.deepEqual((await next).value,{a:false,b:true,c:9});
  await queue(access,'b',true);
  assert.equal(writes,3,'matching stored value needs no write');
});

test('shared settings do not pass saving as a panel-wide disabled state', async () => {
  const panel=await source('./PackageSlotView.vue');
  const controls=await source('./PackageSettingsFields.vue');
  assert.doesNotMatch(panel,/saving\.value|:disabled="[^"]*\bsaving\b/);
  assert.match(panel,/:pending="pendingSelections"/);
  assert.match(panel,/fieldErrors\.set\(key/);
  assert.equal((controls.match(/:disabled="disabled \|\| pending\?\.has\(row\.key\)/g)||[]).length,5);
  assert.match(controls,/fieldErrors\?\.has\(row\.key\)/);
});
