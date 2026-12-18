import assert from 'node:assert/strict';
import test from 'node:test';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';

const project = fileURLToPath(new URL('../../../../', import.meta.url));
const bundle = await build({ stdin: { resolveDir: project, contents: `
  export { bindRuntimeActions, PLUGIN_ACTIONS_REMOTE, PAGE_DIALOG_REMOTE } from './src/plugins/content/external-pages/runtimeActions';
  export { createPackagePageDialogService } from './src/plugins/content/external-pages/pageDialogService';
  export { createSlotRegistry, applicationSlotOwner } from './src/plugins/ui-slots/registry';
` }, bundle: true, write: false, platform: 'node', format: 'esm' });
const { bindRuntimeActions, PLUGIN_ACTIONS_REMOTE, PAGE_DIALOG_REMOTE, createPackagePageDialogService,
  createSlotRegistry, applicationSlotOwner } = await import('data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].contents).toString('base64'));
const tick = () => new Promise(resolve => setImmediate(resolve));

test('runtime actions use existing list and keyed slots, including newly declared names, without changing slot declarations', async () => {
  const registry = createSlotRegistry({
    'library.folder-actions': {kind:'list'}, 'extensions.extra-actions': {kind:'list'},
    'plugins.card-actions': {kind:'keyed'}, 'example.parent': {kind:'list'},
    'shell.content': {kind:'single'},
  });
  const root = applicationSlotOwner(registry);
  const screen = {};
  registry.register('shell.content',{kind:'single',component:screen});
  const buttons = {button:{name:'button'},menu:{name:'menu'}};
  const dialog = createPackagePageDialogService();
  const make = (slot,id,order=70) => ({slot,id,pluginId:'org.test.plugin',revision:'r1',label:id,order});
  let rows = [make('library.folder-actions','one'),make('extensions.extra-actions','two'),make('plugins.card-actions','high',20),
    make('plugins.card-actions','low',10),make('shell.content','replace'),make('extension.nested-actions','nested')];
  const listeners = new Map(), calls = [];
  let instancesChanged;
  const gateway = { async resolve(service) {
    assert.ok([PLUGIN_ACTIONS_REMOTE,PAGE_DIALOG_REMOTE].includes(service));
    return { async subscribe(name,handler){listeners.set(name,handler);return {done:new Promise(()=>{})};},
      async call(method,params){assert.equal(service,PLUGIN_ACTIONS_REMOTE);if(method==='listActions')return rows;
        assert.equal(method,'invokeAction');calls.push(params);},
      async close(){} };
  } };
  const host = {
    async list(){return [{manifest:{id:'org.test.plugin',dataVersion:1,modules:[{id:'page',runtime:'isolated-web'}]},
      desired:'enabled',dataVersion:1,revision:'r1'}];},
    subscribe(){return ()=>{};}, subscribeInstances(fn){instancesChanged=fn;return ()=>{};},
    report(error){assert.fail(String(error));},
  };
  const stop = bindRuntimeActions(registry,gateway,host,dialog,buttons);
  try {
    await tick();
    const row = registry.resolve(root,'library.folder-actions')[0];
    assert.equal(row.component,buttons.button);
    await row.bindings.invoke();
    assert.deepEqual(calls[0],{slot:'library.folder-actions',pluginId:'org.test.plugin',revision:'r1',actionId:'one'});
    assert.equal(registry.resolve(root,'extensions.extra-actions')[0].bindings.label,'two');
    assert.equal(registry.resolve(root,'shell.content')[0].component,screen);
    const card = registry.resolve(root,'plugins.card-actions',{},'org.test.plugin')[0];
    assert.equal(card.component,buttons.menu);
    assert.deepEqual(card.bindings.actions.map(a=>a.id),['low','high']);
    assert.equal(registry.resolve(root,'plugins.card-actions',{},'org.other.plugin').length,0);
    await card.bindings.actions[0].invoke();
    assert.equal(calls[1].slot,'plugins.card-actions');
    const removeParent = registry.register('example.parent',{kind:'list',id:'parent',component:{},
      children:{'extension.nested-actions':{kind:'list'}}});
    const parent = registry.resolve(root,'example.parent')[0].owner;
    assert.equal(registry.resolve(parent,'extension.nested-actions')[0].bindings.label,'nested');
    removeParent();
    assert.equal(registry.kindOf('extension.nested-actions'),undefined);
    await listeners.get('pageDialogRequested')({slot:'library.folder-actions',pluginId:'org.test.plugin',revision:'r1',actionId:'one',pageId:'page'});
    assert.equal(dialog.active.value?.label,'one');
    rows=[];
    instancesChanged();
    await tick();
    assert.equal(dialog.active.value,undefined);
    assert.equal(registry.resolve(root,'library.folder-actions').length,0);
  } finally { stop(); registry.dispose(); }
});
