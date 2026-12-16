import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import ts from 'typescript';
async function load(file) {
  const {outputText}=ts.transpileModule(await readFile(new URL(file,import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.ESNext}});
  return import('data:text/javascript,'+encodeURIComponent(outputText));
}
const {bindWindowSlotAnchor,projectWindowAnchor}=await load('./windowSlotAnchor.ts');
const {createSlotRegistry}=await load('../../ui-slots/registry.ts');
const params={slot:'navigation.account-actions',id:'mono.ui-settings',rect:{x:20,y:25,width:40,height:40}};
const call='page.nativeSlot.place';
test('only a live shell can place the registered settings item; placement does not activate it',async()=>{
  const items=[]; let current=true, available=true;
  const dispatch=bindWindowSlotAnchor(()=>available,rect=>{items.push(rect);return !!rect;})(async()=>512,()=>current);
  assert.equal(await dispatch({method:'other',params:{}}),512);
  assert.equal(await dispatch({method:call,params}),true);
  assert.deepEqual(items,[params.rect]);
  for(const id of ['mono.account-bar','mono.ui-settings.open']) await assert.rejects(dispatch({method:call,params:{...params,id}}),{code:'PERMISSION_DENIED'});
  for(const rect of [{...params.rect,width:200},{...params.rect,x:Infinity},{...params.rect,y:-1},{...params.rect,url:'foo'}]) await assert.rejects(dispatch({method:call,params:{...params,rect}}),{code:'INVALID_ARGUMENT'});
  await dispatch({method:call,params:{...params,rect:null}});
  assert.equal(items.at(-1),null);
  available=false;
  assert.equal(await dispatch({method:call,params}),false);
  current=false;
  await assert.rejects(dispatch({method:call,params}),{code:'PLUGIN_DISABLED'});
  assert.equal(items.length,2);
});
test('host projects the anchor and rejects clipping outside iframe or shell',()=>{
  const shell={left:10,top:20,width:120,height:150}, frame={left:15,top:25,width:100,height:100};
  assert.deepEqual(projectWindowAnchor(params.rect,frame,shell),{x:25,y:30,width:40,height:40});
  assert.equal(projectWindowAnchor({...params.rect,x:70},frame,shell),null);
  assert.equal(projectWindowAnchor(params.rect,{...frame,left:105},shell),null);
});
test('the original registered button is addressable without mounting its account component',()=>{
  const registry=createSlotRegistry();
  const account={}, settings={};
  registry.register('root',{kind:'single',component:{},children:{'navigation.account':{kind:'single'}}});
  registry.register('navigation.account',{kind:'single',component:account,children:{'navigation.account-actions':{kind:'list'}}});
  const remove=registry.register('navigation.account-actions',{kind:'list',id:'mono.ui-settings',component:settings,bindings:{navigation:'original'}});
  const parent=registry.resolve(registry.resolveRoot()[0].owner,'navigation.account')[0];
  const [button]=registry.resolve(parent.owner,'navigation.account-actions',{locale:'zh-CN'});
  assert.equal(button.id,'mono.ui-settings');
  assert.equal(button.component,settings);
  assert.deepEqual(button.bindings,{locale:'zh-CN',navigation:'original'});
  remove();
  assert.equal(registry.resolve(parent.owner,'navigation.account-actions').length,0);
});
