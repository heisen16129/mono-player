import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { createRequire } from 'node:module';

// Exercise the real MiOT store; only its existing control API is mocked.
const require=createRequire(import.meta.url);
const bundled=await build({entryPoints:['plugins/miot/ui/store.ts'],bundle:true,platform:'node',format:'cjs',write:false,external:['vue'],plugins:[{name:'isolated-miot-startup',setup(builder){builder.onResolve({filter:/^\.\/(api|mono)$/},args=>({path:args.path,namespace:'fixture'}));builder.onLoad({filter:/.*/,namespace:'fixture'},()=>({contents:'const f=globalThis.__miotStartupFixture; export const {get,post,del,getPlaylistSongs,messageOf,query,notify,watchSpeakerStatus}=f;',loader:'js'}));}}]});
const deferred=()=>{let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b;});return{promise,resolve,reject};};
const flush=async()=>{for(let i=0;i<12;i++)await Promise.resolve();};
const list=[{id:9,name:'Other list',song_count:1},{id:1,name:'全部歌曲',song_count:2}];
const tracks=[{id:101,title:'Fixture A',artist:'Fixture',duration:120},{id:102,title:'Fixture B',artist:'Fixture',duration:120}];
function create({groupsFail=false,songsFail=false,devices=deferred()}={}) {
  const requests=[],messages=[],watchTargets=[];
  globalThis.__miotStartupFixture={
    async get(path){requests.push(path);if(path==='/config')return{server_host_status:'ok'};if(path==='/playlists')return list;if(path==='/auth/status')return[{id:'account'}];if(path==='/mina/devices')return devices.promise;if(path==='/groups'){if(groupsFail)throw Error('fixture group timeout');return[];}if(path.startsWith('/player/status'))return{is_playing:false,current_song:null,position:0,duration:0};if(path.includes('/progress'))return{song_id:102};return[];},
    async getPlaylistSongs(id){requests.push(`/playlists/${id}/songs`);if(songsFail)throw Error('fixture catalogue read failed');return id==='1'?tracks:[tracks[0]];},
    post:async(path)=>{throw Error('Unexpected mutation: '+path);},del:async()=>{throw Error('Unexpected delete');},messageOf:e=>e.message,query:()=>'',notify:(message,type)=>messages.push({message,type}),watchSpeakerStatus:async target=>{watchTargets.push(target);return()=>{};},
  };
  const module={exports:{}};new Function('require','module','exports',bundled.outputFiles[0].text)(require,module,module.exports);
  return{store:module.exports,requests,messages,watchTargets,devices};
}
// Offline or very slow speakers do not gate the local catalogue.
{
  const f=create();const {store}=f;
  await store.initialize();
  assert.equal(store.state.initialized,true);assert.equal(store.state.loading,false);assert.equal(store.state.deviceConnecting,true);
  assert.equal(store.state.selectedPlaylistId,'1');assert.deepEqual(store.state.songs.map(t=>t.id),[101,102]);assert.equal(store.state.currentDeviceId,'');assert.equal(store.state.songsError,'');
  assert.ok(f.requests.includes('/playlists/1/songs'));assert.ok(!f.requests.some(p=>p.startsWith('/player/status')));
  f.devices.reject(Error('fixture speaker timeout'));await flush();
  assert.equal(store.state.deviceConnecting,false);assert.deepEqual(store.state.songs.map(t=>t.id),[101,102]);assert.equal(store.state.startupError,'');assert.ok(f.messages.some(m=>m.message==='fixture speaker timeout'));
  assert.equal(f.watchTargets.length,0);store.disposeStore();
}
// Late device selection must supplement playlist progress, not replace/reset songs.
{
  const f=create({groupsFail:true});const {store}=f;
  await store.initialize();assert.equal(store.state.selectedPlaylistId,'1');assert.deepEqual(store.state.songs.map(t=>t.id),[101,102]);assert.equal(store.state.playlistProgress,null);
  const listIdentity=store.state.songs;
  f.devices.resolve([{account_id:'account',last_selected_device_id:'speaker2',devices:[{device_id:'speaker1',managed:true},{device_id:'speaker2',managed:true}]}]);await flush();
  assert.equal(store.state.currentDeviceId,'speaker2');assert.equal(store.state.deviceConnecting,false);assert.equal(store.state.songs,listIdentity);assert.equal(store.state.playlistProgress.song_id,102);assert.equal(store.lastPlayedSong.value.id,102);
  assert.ok(f.requests.includes('/playlists/1/progress'));assert.ok(f.requests.some(p=>p.startsWith('/player/status')));assert.ok(f.messages.some(m=>m.message==='fixture group timeout'));assert.equal(f.watchTargets.length,1);
  store.disposeStore();
}
// Re-entering reloads a retained active playlist, even when no device exists.
{
  const devices=deferred();devices.resolve([]);const f=create({devices});const {store}=f;
  await store.initialize();await flush();await store.selectPlaylist('9');assert.equal(store.state.selectedPlaylistId,'9');const before=f.requests.filter(p=>p==='/playlists/9/songs').length;
  store.disposeStore();await store.initialize();await flush();assert.equal(store.state.selectedPlaylistId,'9');assert.deepEqual(store.state.songs.map(t=>t.id),[101]);assert.equal(f.requests.filter(p=>p==='/playlists/9/songs').length,before+1);assert.ok(!f.requests.some(p=>p.startsWith('/player/status')));store.disposeStore();
}
// A catalogue read error is scoped to the list while a cached device can initialize.
{
  const devices=deferred();devices.resolve([{account_id:'account',devices:[{device_id:'speaker',managed:true}]}]);const f=create({devices,songsFail:true});const {store}=f;
  await store.initialize();await flush();assert.equal(store.state.songsError,'fixture catalogue read failed');assert.equal(store.state.startupError,'');assert.equal(store.state.currentDeviceId,'speaker');store.disposeStore();
}
console.log('MIOT_STARTUP_CATALOGUE_INDEPENDENT_PASS: delayed/offline device, group failure, later progress, retained playlist and list-local errors');
