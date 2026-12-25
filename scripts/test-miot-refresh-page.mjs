import assert from 'node:assert/strict';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import { buildTrustedUI } from './build-trusted-ui.mjs';

const stage=path.resolve('.tmp','miot-refresh-page-test-109');
await mkdir(stage,{recursive:true});
const rel=p=>path.relative(stage,path.resolve(p)).replaceAll('\\','/');
const entry=path.join(stage,'entry.ts');
await writeFile(entry,`export { default as App } from '${rel('plugins/miot/ui/views/MainPage.vue')}'; export { state } from '${rel('plugins/miot/ui/store.ts')}';`);
const api=`
const f=globalThis.refreshFixture;
export const get=async p=>{
  f.requests.push(p);
  if(p==='/config')return{server_host:'http://192.168.1.1:17843',server_host_status:'ok'};
  if(p==='/playlists?refresh=1'){f.refreshed=true;return[{id:1,name:'Fixture playlist',song_count:f.after.length}]}
  if(p.startsWith('/player/favorite/status'))return{is_favorited:f.refreshed};
  return [];
};
export const getPlaylistSongs=async id=>{f.requests.push('/playlists/'+id+'/songs');await new Promise(r=>setTimeout(r,100));return f.after;};
export const post=async()=>({}),del=async()=>({}),messageOf=e=>String(e),query=()=>'',postEnvelope=async()=>({}),unwrap=v=>v;
`;
const mono=`export const notify=(text,type)=>globalThis.refreshFixture.messages.push({text,type}),watchSpeakerStatus=async()=>()=>{};`;
const virtualModules={
  './api':api,'../api':api,'./mono':mono,'../mono':mono,
  '../runtime':`import { reactive } from 'vue';export const navigation=reactive({page:'main',playerPopup:'',devicePickerOpen:false,editorOpen:false});export const closePage=()=>{},openPage=()=>{},isWebFRuntime=false,useNativeSlider=false,useNativeUI=false,useNativeList=false;`,
  '../covers':`import {ref} from 'vue'; export const useSongCover=()=>({src:ref(''),onError:()=>{}});export const songCoverUrl=()=>'';`,
};
const built=await buildTrustedUI(entry,{virtualModules});
const vue=await readFile('node_modules/vue/dist/vue.global.prod.js','utf8');
let css=(await readFile('plugins/miot/ui/style.css','utf8'))+'\n'+(await readFile('plugins/miot/ui/mono-theme.css','utf8'))+'\n'+(built.files['ui.css']||'');
for(const name of ['material-icons-player.otf','miot-ui-icons.otf']){
  const data=(await readFile('plugins/miot/ui/assets/fonts/'+name)).toString('base64');
  css=css.replaceAll("url('./assets/fonts/"+name+"')","url(data:font/otf;base64,"+data+")");
}
const init=String.raw`
const track=id=>({id,title:'Fixture track '+id,artist:'Demo',album:'Demo',duration:120});
const first=Array.from({length:100},(_,i)=>track(i+1));
globalThis.refreshFixture={after:[track(1001),track(1002),...first],refreshed:false,requests:[],messages:[]};
const fixture=instantiate({versions:VERSIONS,vue:Vue,'@deepseek-ai/cordis':{}});
Object.assign(fixture.state,{playlists:[{id:1,name:'Fixture playlist',song_count:first.length}],selectedPlaylistId:'1',songSearch:'track',songs:first,player:{current_song:track(31),duration:120,position:16},config:{server_host:'http://192.168.1.1:17843',server_host_status:'ok'}});
Vue.createApp(fixture.App).mount('#app');
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const check=(x,label)=>{if(!x)throw Error(label);};
(async()=>{
  await wait(350); await Vue.nextTick();
  const list=document.querySelector('.sl-list-view-html');
  const height=document.querySelector('.song-row').getBoundingClientRect().height;
  check(list.scrollHeight>list.clientHeight,'real list has scrollable content');
  list.scrollTop=height*20+12;
  list.dispatchEvent(new Event('scroll'));
  await Vue.nextTick();await wait(180);
  const oldTop=list.scrollTop;
  const oldRows=[...document.querySelectorAll('.song-row')];
  const oldAnchor=oldRows.find(el=>el.getBoundingClientRect().bottom>list.getBoundingClientRect().top)?.querySelector('.song-title')?.textContent;
  const refresh=document.querySelector('.toolbar-actions button[title="\u5237\u65b0"]');
  check(refresh&&oldAnchor&&oldTop>height*19,'find refresh button and visible anchor');
  refresh.click();
  await wait(25);
  check(document.querySelector('.sl-list-view-html')===list && list.scrollTop===oldTop,'existing list and scroll survive pending refresh');
  await wait(300);await Vue.nextTick();
  const current=document.querySelector('.sl-list-view-html');
  check(current===list,'refresh keeps same virtual scroller DOM');
  check(fixture.state.songs.length===102 && fixture.state.playlists[0].song_count===102,'refresh updates both visible list and count');
  check(fixture.state.selectedPlaylistId==='1' && fixture.state.songSearch==='track','selected playlist and search preserved');
  check(Math.abs(current.scrollTop-(oldTop+2*height))<=2,'same song retained after earlier tracks were inserted');
  const same=[...document.querySelectorAll('.song-row')].find(el=>el.getBoundingClientRect().bottom>current.getBoundingClientRect().top)?.querySelector('.song-title')?.textContent;
  check(same===oldAnchor,'same visible top song');
  check(document.querySelector('.player-bar-favorite').classList.contains('player-control-active'),'current song heart refreshes');
  check(refreshFixture.requests.includes('/playlists?refresh=1')&&refreshFixture.requests.includes('/playlists/1/songs'),'refresh calls both existing routes');
  document.body.dataset.result='PASS';document.body.dataset.anchor=oldAnchor;document.body.dataset.scroll=String(current.scrollTop);
})().catch(error=>document.body.dataset.result='FAIL:'+error.message);
`;
const factory=built.files['ui.mjs'].replace('export function instantiate','function instantiate');
const html='<!doctype html><html><head><meta charset="utf8"><style>'+css+'\nhtml,body,#app{height:100%;width:100%;margin:0;overflow:hidden}</style></head><body><div id="app" class="mono-client-miot"></div><script>'+vue+'</script><script>'+factory+'\n'+init.replace('VERSIONS',JSON.stringify(built.descriptor.sharedDependencies))+'</script></body></html>';
const target=path.join(stage,'fixture.html');await writeFile(target,html);
const chrome=process.env.MONO_TEST_CHROME||'C:/Program Files/Google/Chrome/Application/chrome.exe';
const run=spawnSync(chrome,['--headless=new','--disable-gpu','--disable-background-networking','--disable-extensions','--no-first-run','--no-default-browser-check','--user-data-dir='+path.join(stage,'chrome'),'--window-size=1083,738','--virtual-time-budget=3000','--dump-dom',pathToFileURL(target).href],{windowsHide:true,encoding:'utf8',timeout:30000,maxBuffer:8*1024*1024});
if(run.error)throw run.error;
assert.equal(run.status,0,run.stderr);
const match=/data-result="([^"]+)"/.exec(run.stdout);
assert.equal(match?.[1],'PASS',match?.[1]||run.stderr.slice(-1000));
console.log('MIOT_ACTUAL_PAGE_REFRESH_RETAINS_SCROLL_PASS',/data-anchor="([^"]+)"/.exec(run.stdout)?.[1]);
