import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { build } from 'esbuild';
import { refreshedScrollTop } from '../plugins/miot/ui/views/refreshScroll.ts';
import { createMiotCatalog } from '../plugins/miot/backend/mono/catalog-v2.mjs';
import { Library } from '../plugins/miot/backend/mono/library.mjs';

const require=createRequire(import.meta.url);
let lists=[{id:1,name:'all',song_count:3},{id:2,name:'other',song_count:1}];
let tracks={1:[{id:7,title:'new track'},{id:4,title:'older'},{id:8,title:'newer'}],2:[{id:99,title:'other'}]};
let held, entered, failSongs=false;
const notices=[], requests=[];
globalThis.__miotRefreshFixture={
  get:async path=>{
    requests.push(path);
    if(path==='/config')return {};
    if(path==='/playlists?refresh=1'||path==='/playlists')return structuredClone(lists);
    return [];
  },
  getPlaylistSongs:async id=>{
    requests.push('/playlists/'+id+'/songs');
    if(held && id==='1'){const wait=held;held=null;entered();await wait;}
    if(failSongs)throw Error('fixture catalogue unavailable');
    return structuredClone(tracks[id]||[]);
  },
  post:async()=>({}),del:async()=>({}),query:()=>'',messageOf:e=>e.message,
  notify:(message,type)=>notices.push({message,type}),watchSpeakerStatus:async()=>()=>{},
};
const built=await build({
  entryPoints:['plugins/miot/ui/store.ts'],bundle:true,platform:'node',format:'cjs',write:false,external:['vue'],
  plugins:[{name:'refresh-fixture',setup(b){
    b.onResolve({filter:/^\.\/(api|mono)$/},a=>({path:a.path,namespace:'fixture'}));
    b.onLoad({filter:/.*/,namespace:'fixture'},()=>({contents:'const f=globalThis.__miotRefreshFixture; export const {get,post,del,getPlaylistSongs,messageOf,query,notify,watchSpeakerStatus}=f;',loader:'js'}));
  }}],
});
const module={exports:{}};
new Function('require','module','exports',built.outputFiles[0].text)(require,module,module.exports);
const store=module.exports;
store.state.selectedPlaylistId='1';store.state.songSearch='track';store.state.songs=[{id:1,title:'old track'}];
let release;
held=new Promise(resolve=>{release=resolve;});
let started=new Promise(resolve=>{entered=resolve;});
let refreshing=store.refreshAll();
await started;
assert.deepEqual(store.state.songs.map(s=>s.id),[1],'keep existing visible rows while fetching');
assert.equal(store.state.songsLoading,false,'do not unmount scrolling list during refresh');
release();await refreshing;
assert.deepEqual(store.state.songs.map(s=>s.id),[7,4,8]);
assert.equal(store.state.selectedPlaylistId,'1');
assert.equal(store.state.songSearch,'track');
assert.equal(store.state.playlists[0].song_count,3);
assert.ok(requests.includes('/playlists?refresh=1')&&requests.includes('/playlists/1/songs'));
assert.equal(notices.at(-1).type,'success');
failSongs=true;
await store.refreshAll();
assert.deepEqual(store.state.songs.map(s=>s.id),[7,4,8]);
assert.equal(store.state.songsError,'','failure must leave the old list visible');
assert.equal(notices.at(-1).type,'error');
failSongs=false;
held=new Promise(resolve=>{release=resolve;});
started=new Promise(resolve=>{entered=resolve;});
refreshing=store.refreshAll();await started;
await store.selectPlaylist('2');
release();await refreshing;
assert.equal(store.state.selectedPlaylistId,'2');
assert.deepEqual(store.state.songs.map(s=>s.id),[99],'stale refresh must not overwrite newly selected playlist');
lists=[{id:1,name:'all',song_count:3}];
await store.refreshAll();
assert.equal(store.state.selectedPlaylistId,'1','removed selection falls back to available playlist');
assert.deepEqual(store.state.songs.map(s=>s.id),[7,4,8]);
store.disposeStore();
assert.equal(refreshedScrollTop([{id:1},{id:2},{id:3},{id:4}],[{id:5},{id:1},{id:2},{id:3},{id:4}],70,64,64),134);
assert.equal(refreshedScrollTop([{id:1},{id:2},{id:3}],[{id:1},{id:3}],70,64,64),64);
console.log('MIOT_CURRENT_PLAYLIST_REFRESH_AND_SCROLL_ANCHOR_PASS');

// Two layers of real catalogue cache must fetch current Mono services again.
const records=new Map();
const storage={get:async key=>records.get(key)??null,set:async(key,value)=>{records.set(key,value)}};
const first={id:1,title:'fixture A',artist:[],duration:1},second={id:2,title:'fixture B',artist:[],duration:1};
let nativeTracks=[first], nativeFavorites=[], nativePlaylists=[{id:'p',name:'fixture',tracks:[first]}];
const calls={library:0,favorite:0,playlist:0};
const providers={
  'mono.library-host-service':{list:async()=>{calls.library++;return structuredClone(nativeTracks)}},
  'mono.favorite-host-service':{favorites:async()=>{calls.favorite++;return{items:structuredClone(nativeFavorites)}}},
  'mono.playlist-host-service':{playlists:async()=>{calls.playlist++;return structuredClone(nativePlaylists)}},
};
const remote={$mount:async ({namespace})=>({...providers[namespace],$close:async()=>{}})};
const catalog=createMiotCatalog(remote);
const library=new Library(catalog,storage,1000);
const before=await library.playlists();
const beforeSongs=await library.playlistSongs(before[0].id);
assert.equal(beforeSongs.length,1);
nativeTracks=[first,second];nativeFavorites=[{id:'fav2',track:second}];nativePlaylists=[{id:'p',name:'fixture',tracks:[second]}];
catalog.invalidateCatalog();library.invalidateSnapshot();
const counts=await library.playlists();
const afterSongs=await library.playlistSongs(counts[0].id);
assert.equal(counts[0].song_count,2);
assert.equal(counts[1].song_count,1);
assert.equal(afterSongs[0].id,beforeSongs[0].id,'unchanged track keeps stable id');
assert.equal(afterSongs[1].title,'fixture B');
assert.deepEqual(calls,{library:2,favorite:2,playlist:2},'one new native read per service for one explicit refresh');
console.log('MIOT_REAL_CATALOG_CACHE_INVALIDATION_PASS');
delete globalThis.__miotRefreshFixture;
process.exit(0);
