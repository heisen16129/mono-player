import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';

const root = new URL('../../../../plugins/',import.meta.url);
const items = [
  ['music-dedup/source','entry.mjs','default','openPage','plugins.card-actions','mono.plugin-manager-host-service','openPackage',{pageId:'page'}],
  ['stem-separation','backend/card-menu.mjs','registerStemCardMenu','openPage','plugins.card-actions','mono.plugin-manager-host-service','openPackage',{pageId:'page'}],
  ['folia-bravais','card-menu.mjs','default','setHomepage','plugins.card-actions','mono.interface-switch-host-service','switchInterface',{slotId:'folia-home-layout',interactionId:'click'}],
  ['miot','backend/mono/player-action.mjs','registerMiotPlayerAction','openSpeaker','player.actions','mono.page-dialog-host-service','openPageDialog',{pageId:'page',interactionId:'click'}],
];
for (const [folder,file,exportName,method,slot,service,destination,expected] of items) test(folder+' directly binds its own exported action',async t=>{
  const path=new URL(folder+'/',root);
  const manifestSource=await readFile(new URL('manifest.json',path),'utf8').catch(error=>{
    if(error.code==='ENOENT')return null;
    throw error;
  });
  if(manifestSource===null)return t.skip('External plugin source is local');
  const manifest=JSON.parse(manifestSource);
  const callback=manifest.id+'.ui-actions';
  assert.ok(manifest.modules.some(module=>module.provides?.some(item=>item.serviceId===callback)));
  const mod=await import(new URL(file,path));
  const bindings=new Map(), exports=new Map(), calls=[];
  const ctx={provide:(id,api)=>bindings.set(id,api),remote:{
    expose: spec=>exports.set(spec.namespace,spec),
    $mount: async spec=>{
      assert.equal(spec.events,undefined);
      if(spec.namespace==='mono.plugin-actions-host-service')return {registerAction:async data=>calls.push(['register',data])};
      assert.equal(spec.namespace,service);
      assert.deepEqual(spec.methods,[destination]);
      return {[destination]:async params=>calls.push(['handler',params])};
    },
  }};
  if(exportName==='default') await mod.default.apply(ctx); else await mod[exportName](ctx);
  const declaration=exports.get(callback);
  assert.ok(declaration?.methods[method]);
  assert.equal(calls.length,1);
  assert.equal(calls[0][1].slot,slot);
  assert.deepEqual(calls[0][1].handler,{serviceId:callback,method});
  assert.equal(await bindings.get(callback)[method]({interactionId:'click'}),null);
  assert.deepEqual(calls[1],['handler',expected]);
});
