import assert from 'node:assert/strict';
import { webcrypto } from 'node:crypto';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

if (!globalThis.crypto) globalThis.crypto = webcrypto;
const cwd = fileURLToPath(new URL('../../../', import.meta.url));
const bundle = await build({
  stdin: {contents: "export { createFrontendServiceTransport } from './src/plugin-host/pages/frontendServices'; export { exposeNotificationMethod } from './src/plugins/notifications/pageService'; export { createNotificationsService } from './src/plugins/notifications/model'; export { createWindowPlaylistService } from './src/plugins/content/external-pages/windowPlaylist'; export { createRemoteServices } from './src/plugins/remote-client/services'; export { createPluginManagerPageService } from './src/plugins/plugin-manager-ui/services/pageService';", resolveDir: cwd},
  bundle: true, write: false, platform: 'node', format: 'esm',
});
const { createFrontendServiceTransport, exposeNotificationMethod, createNotificationsService, createRemoteServices, createWindowPlaylistService, createPluginManagerPageService } =
  await import('data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].contents).toString('base64'));

function harness(t) {
  const notifications = createNotificationsService({ schedule: () => () => {} });
  let clock = 0, live = true, inventoryReads = 0;
  const revokeService = exposeNotificationMethod(notifications, () => clock);
  t.after(() => { revokeService(); notifications.dispose(); });
  const activation = {pluginId: 'org.test.folia', instanceId: 'one', packageRevision: 'r1', moduleId: 'page'};
  const item = {manifest: {id: activation.pluginId, name: 'Test Folia',
    modules: [{id:'page', requires:[{serviceId:'mono.notifications', version:'^1.0.0', optional:true}]}]},
    desired:'enabled', revision:'r1'};
  let permissions = ['services.call', 'notifications.show'];
  const passThrough = [];
  const route = createFrontendServiceTransport(async (page, req) => {
    if (req.method === 'host.describe') return {pluginId: page.pluginId, instanceId: page.instanceId, permissions};
    passThrough.push(req); return 'native';
  }, async () => { inventoryReads++; return [item]; });
  const bind = page => (method, params) => route(page, {apiVersion:2, requestId:'request', method, params}, () => live);
  const request = bind(activation);
  return { activation, item, notifications, request, bind, passThrough, get inventoryReads() { return inventoryReads; },
    expire: () => { clock += 10001; }, revoke: () => { permissions = ['services.call']; },
    stop: () => { live = false; }, revokeService,
  };
}
const service = 'mono.notifications';
const params = (handle, message, type = 'error') => ({ handle, method:'showNotification', params:{message, type} });

test('same notification model renders internal and isolated plugin calls', async t => {
  const h = harness(t);
  const shown = [];
  const off = h.notifications.subscribe(() => shown.push(h.notifications.getSnapshot()));
  t.after(off);
  assert.equal('show' in h.notifications, false);
  h.notifications.showNotification({message:'Internal failure', type:'error'});
  const directory = createRemoteServices({ request: h.request });
  const remote = await directory.resolve(service);
  assert.deepEqual(Object.keys(remote.descriptor.methods), ['showNotification']);
  await remote.call('showNotification', {message:'Cannot play', type:'error'});
  assert.deepEqual(shown, [{message:'Internal failure', variant:'error'},
    {message:'插件「Test Folia」：Cannot play', variant:'error'}]);
  assert.equal(h.inventoryReads,1);
  await remote.close();
  await assert.rejects(remote.call('showNotification', {message:'late', type:'info'}), {code:'PLUGIN_DISABLED'});
});

test('checking permission, declaration, instance lifetime, and provider withdrawal', async t => {
  const h = harness(t);
  h.item.manifest.modules[0].requires[0].version='^2.0.0';
  await assert.rejects(h.request('services.resolve',{serviceId: service}), {code:'UNSUPPORTED'});
  h.item.manifest.modules[0].requires[0].version='^1.0.0';
  await assert.rejects(h.bind({...h.activation,moduleId:'undeclared'})('services.resolve',{serviceId:service}), {code:'PERMISSION_DENIED'});
  const {handle} = await h.request('services.resolve',{serviceId:service});
  assert.equal(await h.bind({...h.activation,instanceId:'another'})('services.call',params(handle,'Cannot cross instance')), 'native');
  h.revoke();
  await assert.rejects(h.request('services.resolve',{serviceId:service}), {code:'PERMISSION_DENIED'});
  await assert.rejects(h.request('services.call',params(handle,'Cannot show')), {code:'PERMISSION_DENIED'});
  h.stop();
  await assert.rejects(h.request('services.call',params(handle,'Stopped')), {code:'PLUGIN_DISABLED'});
  assert.equal(h.notifications.getSnapshot().message,null);
  assert.equal(await h.request('services.resolve',{serviceId:'mono.library-host-service'}),'native');
});

test('strict input and per-plugin deduplication/rate limit span service handles', async t => {
  const h = harness(t);
  const one = await h.request('services.resolve',{serviceId:service});
  const two = await h.request('services.resolve',{serviceId:service});
  assert.notEqual(one.handle, two.handle);
  await assert.rejects(h.request('services.call',{...params(one.handle,'spoof'), params:{message:'bad', type:'info', title:'Mono'}}), {code:'INVALID_ARGUMENT'});
  await assert.rejects(h.request('services.call',params(one.handle,'x'.repeat(401))), {code:'INVALID_ARGUMENT'});
  await h.request('services.call',params(one.handle,'Failed'));
  await h.request('services.call',params(two.handle,'Failed'));
  await h.request('services.call',params(one.handle,'Second'));
  await h.request('services.call',params(two.handle,'Third'));
  await h.request('services.call',params(one.handle,'Fourth'));
  assert.equal(h.notifications.getSnapshot().message,'插件「Test Folia」：Third');
  h.expire();
  await h.request('services.call',params(one.handle,'Fourth'));
  assert.equal(h.notifications.getSnapshot().message,'插件「Test Folia」：Fourth');
  h.revokeService();
  await assert.rejects(h.request('services.call',params(two.handle,'Removed')), {code:'PLUGIN_DISABLED'});
});


test('playlist web handles open dialogs only in their own live page', async () => {
  const activation = { pluginId: 'org.test.folia', instanceId: 'one', packageRevision: 'r1', moduleId: 'page' };
  const track = { id: 3 };
  const opened = [];
  let permissions = ['services.call', 'library.read', 'playlists.read', 'playlists.write'];
  let live = true, finishRefresh, refreshStarted;
  const service = createWindowPlaylistService({
    available: () => true,
    findTrack: id => id === track.id ? track : undefined,
    refresh: () => refreshStarted ? new Promise(resolve => { finishRefresh = resolve; refreshStarted(); }) : Promise.resolve(),
    open: value => opened.push(value),
    openCreate: () => opened.push('create'),
  });
  const native = async (page, request) => request.method === 'host.describe'
    ? { pluginId: page.pluginId, instanceId: page.instanceId, permissions }
    : 'native';
  const packages = async () => [{ manifest: { id: activation.pluginId, name: 'Folia', modules: [
    { id: 'page', requires: [{ serviceId: service.serviceId, version: '^1.0.0' }] },
  ] }, revision: 'r1', desired: 'enabled' }];
  const route = createFrontendServiceTransport(native, packages, service);
  const request = (method, params) => route(activation, { apiVersion: 2, requestId: 'request', method, params }, () => live);
  const handle = await createRemoteServices({ request }).resolve(service.serviceId);
  await handle.call('openAdd', { trackId: 3 });
  await handle.call('openCreate', {});
  await assert.rejects(handle.call('openCreate', { trackId: 3 }), { code: 'INVALID_ARGUMENT' });
  await assert.rejects(handle.call('openAdd', { trackId: 4 }), { code: 'NOT_FOUND' });
  const otherWindow = createFrontendServiceTransport(native, packages);
  assert.equal(await otherWindow(activation, { method: 'services.resolve', params: { serviceId: service.serviceId } }), 'native');
  permissions = ['services.call', 'playlists.read', 'playlists.write'];
  await assert.rejects(handle.call('openAdd', { trackId: 3 }), { code: 'PERMISSION_DENIED' });
  permissions.push('library.read');
  const started = new Promise(resolve => { refreshStarted = resolve; });
  const pending = handle.call('openAdd', { trackId: 3 });
  await started;
  live = false;
  finishRefresh();
  await assert.rejects(pending, { code: 'PLUGIN_DISABLED' });
  assert.deepEqual(opened, [track, 'create']);
});

test('scoped manager service only opens the native panel for a live, declared caller', async () => {
  const activation = {pluginId:'org.test.folia',instanceId:'one',packageRevision:'r1',moduleId:'page'};
  let live = true, available = true, opened = 0, declares = true, allowed = true;
  const manager = createPluginManagerPageService({ available: () => available, open: () => { opened++; } });
  const playlist = createWindowPlaylistService({ available: () => false });
  const routes = createFrontendServiceTransport(async (page, req) => {
    if (req.method === 'host.describe') return {
      pluginId:page.pluginId, instanceId:page.instanceId, permissions:allowed ? ['services.call'] : [],
    };
    throw {code:'NOT_FOUND'};
  },async () => [{manifest:{id:activation.pluginId,name:'Folia',modules:[{id:'page',requires:declares ?
    [{serviceId:manager.serviceId,version:'^1.0.0'}] : []}]},revision:'r1',desired:'enabled'}], [playlist,manager]);
  const call = (page,method,params) => routes(page,{method,params},() => live);
  const request = (method,params) => call(activation,method,params);
  declares = false;
  await assert.rejects(request('services.resolve',{serviceId:manager.serviceId}),{code:'PERMISSION_DENIED'});
  declares = true;
  const remote = await createRemoteServices({request}).resolve(manager.serviceId);
  assert.deepEqual(Object.keys(remote.descriptor.methods),['open']);
  await assert.rejects(remote.call('open',{action:'install'}),{code:'INVALID_ARGUMENT'});
  await assert.rejects(call({...activation,instanceId:'other'},'services.call',{
    handle:remote.descriptor.handle,method:'open',params:{},
  }),{code:'NOT_FOUND'});
  await remote.call('open',{});
  available = false;
  await assert.rejects(remote.call('open',{}),{code:'NOT_FOUND'});
  available = true; allowed = false;
  await assert.rejects(remote.call('open',{}),{code:'PERMISSION_DENIED'});
  allowed = true; live = false;
  await assert.rejects(remote.call('open',{}),{code:'PLUGIN_DISABLED'});
  assert.equal(opened,1);
});
