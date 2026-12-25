import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { build } from 'esbuild';
import { createMiotLogger, writeDiagnostic, flushDiagnostics } from '../plugins/miot/backend/quickjs/diagnostics.mjs';

// Exercise the actual store with Vue reactivity and an isolated mock HTTP API.
const require = createRequire(import.meta.url);
const messages = [];
let settings = { force_mp3: false, volume_normalize: false, ai_config: { enabled: false, model: 'fixture' } };
let failWrite = false, failRead = false, rejectPlayback = false;
let playbackError = 'failed to resume playback';
let holdWrite, writeEntered;
const get = async path => {
  if (path === '/config') {
    if (failRead) throw Error('read timeout');
    return JSON.parse(JSON.stringify(settings));
  }
  if (path.startsWith('/player/status')) return { duration: 180, position: 25, is_playing: false, current_song: { id: 1 }, play_mode: 'order' };
  return [];
};
const post = async (path, body) => {
  if (path === '/config') {
    if (holdWrite) { const wait = holdWrite; holdWrite = undefined; writeEntered(); await wait; }
    if (failWrite || body.volume_normalize === true && body.force_mp3 === undefined) throw Error('storage quota');
    settings = { ...settings, ...JSON.parse(JSON.stringify(body)) };
    return {};
  }
  if (rejectPlayback) throw Error(playbackError);
  return {};
};
globalThis.__miotFixture = {
  get, post, del: async () => ({}), getPlaylistSongs: async () => [],
  messageOf: e => e.message, query: () => '',
  notify: (message, type) => messages.push({ message, type }), watchSpeakerStatus: async () => () => {},
};
const result = await build({
  entryPoints: ['plugins/miot/ui/store.ts'], bundle: true, platform: 'node', format: 'cjs',
  write: false, external: ['vue'],
  plugins: [{
    name: 'isolated-miot-services',
    setup(builder) {
      builder.onResolve({ filter: /^\.\/(api|mono)$/ }, args => ({ path: args.path, namespace: 'miot-fixture' }));
      builder.onLoad({ filter: /.*/, namespace: 'miot-fixture' }, () => ({
        contents: `const f=globalThis.__miotFixture; export const {get,post,del,getPlaylistSongs,messageOf,query,notify,watchSpeakerStatus}=f;`,
        loader: 'js',
      }));
    },
  }],
});
const module = { exports: {} };
new Function('require', 'module', 'exports', result.outputFiles[0].text)(require, module, module.exports);
const store = module.exports;
await store.loadConfig();
assert.equal(await store.saveConfig({ force_mp3: true }), true);
assert.equal(store.state.config.force_mp3, true);
failWrite = true;
assert.equal(await store.saveConfig({ force_mp3: false }), false);
assert.equal(store.state.config.force_mp3, true, 'confirmed setting restored on failed write');
assert.equal(store.state.configSaving, false);
failRead = true;
assert.equal(await store.saveConfig({ ai_config: { enabled: true, model: 'unsaved' } }), false);
assert.equal(store.state.config.ai_config.model, 'fixture', 'nested confirmed value restored even when readback unavailable');
failWrite = failRead = false;
// Two concurrent edits: only the acknowledged one can be committed.
let release;
holdWrite = new Promise(resolve => { release = resolve; });
const entered = new Promise(resolve => { writeEntered = resolve; });
const a = store.saveConfig({ force_mp3: false });
await entered;
const b = store.saveConfig({ volume_normalize: true });
release();
assert.equal(await a, false);
assert.equal(await b, false);
assert.equal(store.state.config.force_mp3, false, 'first successful write remains committed');
assert.equal(store.state.config.volume_normalize, false, 'second failed write rolls back');
assert.equal(store.state.configSaving, false);

// A real Vue parent error boundary must not be triggered by a failed business
// event. This is the same async component event mechanism used by Mono slots.
const { createRenderer, defineComponent, h, onErrorCaptured, nextTick } = require('vue');
let boundaryFailures = 0;
let fireSave, firePlayer;
const Child = defineComponent({
  emits: ['save', 'play'],
  setup(_, { emit }) {
    fireSave = () => emit('save');
    firePlayer = () => emit('play');
    return () => h('button');
  },
});
const Root = defineComponent({
  setup() {
    onErrorCaptured(() => { boundaryFailures++; return false; });
    return () => h(Child, { onSave: () => store.saveConfig({ force_mp3: true }), onPlay: () => store.playerAction('/player/toggle') });
  },
});
const renderer = createRenderer({
  createElement: tag => ({ tag }), createText: text => ({ text }), createComment: text => ({ text }),
  setText: () => {}, setElementText: () => {}, parentNode: () => null, nextSibling: () => null,
  insert: () => {}, remove: () => {}, patchProp: () => {},
});
const app = renderer.createApp(Root); app.mount({});
store.state.currentAccountId = 'fixture'; store.state.currentDeviceId = 'fixture';
store.state.player.duration = 180; store.state.player.position = 25; store.state.player.current_song = { id: 1 };
failWrite = true; rejectPlayback = true;
fireSave(); firePlayer();
await new Promise(resolve => setTimeout(resolve, 30)); await nextTick();
assert.equal(boundaryFailures, 0, 'failed save and play must not enter Vue slot boundary');
assert.equal(store.state.configSaving, false); assert.equal(store.state.playerBusy, false);
await assert.doesNotReject(() => store.seekPlayer(60));
await assert.doesNotReject(() => store.setPlaybackSpeed(1.5));
await assert.doesNotReject(() => store.setPlayMode('random'));
playbackError = '设备未初始化完成，请稍等几秒';
assert.equal(await store.playerAction('/player/toggle'), false);
assert.ok(messages.some(x => x.type === 'error' && x.message === playbackError));
assert.equal(store.state.playerBusy, false);
assert.equal(boundaryFailures, 0);
app.unmount();
assert.ok(messages.some(x => x.type === 'error' && x.message === 'storage quota'));
assert.ok(messages.some(x => x.type === 'error' && x.message === 'failed to resume playback'));
console.log('MIOT_UI_BUSINESS_ERRORS_PASS');

// The restored SDK logger projects stages and numeric codes only.
const logs = [];
const logger = createMiotLogger({ info: x => logs.push(x), warn: x => logs.push(x), error: x => logs.push(x) });
logger.warn('[MinaClient] play-music ubus non-zero code=3012 message=SECRET_TOKEN data={"device":"PRIVATE_ID"}');
logger.warn('[MinaClient] player_play_music device returned code=-5 data={"cookie":"SECRET_COOKIE"}');
logger.info('[MinaClient] playback API=music');
logger.warn('[ConfigManager] save failed: storage quota SECRET_PATH');
logger.info('[auth] credential SECRET_AUTH');
logger.warn('[PlaylistManager] Failed to play URL on any target device');
assert.equal(logs.length, 5);
assert.ok(logs.some(x => x.includes('"code":3012')));
assert.ok(logs.some(x => x.includes('"code":-5')));
assert.ok(logs.some(x => x.includes('storage-quota')));
assert.ok(logs.some(x => x.includes('device-command-failed')));
assert.ok(logs.every(x => !x.includes('SECRET') && !x.includes('PRIVATE_ID')));
console.log('MIOT_SANITIZED_DIAGNOSTICS_PASS');
const publicCalls=[];
globalThis.hostRequest=async (method, input) => {
  publicCalls.push({gateway:method, ...JSON.parse(input)});
  return JSON.stringify({ok:true,data:true});
};
writeDiagnostic('warn',{component:'fixture',stage:'test'});
await flushDiagnostics();
assert.deepEqual(publicCalls,[{gateway:'services.call',serviceId:'mono.log-host-service',method:'write',params:{level:'warn',text:JSON.stringify({source:'miot-diagnostic',component:'fixture',stage:'test'})}}]);
assert.equal(publicCalls[0].serviceId,'mono.log-host-service');
console.log('MIOT_PUBLIC_LOG_SERVICE_PASS');
// Slow log service cannot hold the calling JS operation or fill its RPC pool.
let unblock, inFlight = 0, peak = 0;
const slowCalls=[];
globalThis.hostRequest=async (gateway, input) => {
  inFlight++; peak=Math.max(peak,inFlight);
  slowCalls.push(JSON.parse(input));
  if(slowCalls.length===1) await new Promise(resolve => { unblock=resolve; });
  inFlight--;
  return JSON.stringify({ok:true,data:true});
};
assert.equal(writeDiagnostic('info',{stage:'first'}),undefined);
assert.equal(slowCalls.length,1);
for(let i=0;i<150;i++) writeDiagnostic('info',{stage:'routine',i});
writeDiagnostic('error',{stage:'keep-error'});
assert.equal(slowCalls.length,1,'business caller does not await log sink');
unblock(); await flushDiagnostics();
assert.equal(peak,1,'one log service RPC at a time');
assert.ok(slowCalls.length<=97,'bounded queue including in-flight call');
assert.ok(slowCalls.some(x=>x.params.level==='error'&&x.params.text.includes('keep-error')));
globalThis.hostRequest=async()=>JSON.stringify({ok:false,error:{message:'disabled'}});
writeDiagnostic('warn',{stage:'service-disabled'});
await assert.doesNotReject(flushDiagnostics);
console.log('MIOT_ASYNC_LOG_BACKPRESSURE_PASS');
delete globalThis.hostRequest;
delete globalThis.__miotFixture;
process.exit(0);
