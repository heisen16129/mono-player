import assert from 'node:assert/strict';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import { buildTrustedUI } from './build-trusted-ui.mjs';
import { randomUUID } from 'node:crypto';

const stage=path.resolve('.tmp','miot-entry-page-'+randomUUID());await mkdir(stage,{recursive:true});
const rel=p=>path.relative(stage,path.resolve(p)).replaceAll('\\','/');
const entry=path.join(stage,'entry.ts');
await writeFile(entry,`export { default as App } from '${rel('plugins/miot/ui/views/MainPage.vue')}';export { state,initialize,disposeStore } from '${rel('plugins/miot/ui/store.ts')}';`);
const api=`const f=globalThis.miotEntryFixture;export const get=async p=>{f.requests.push(p);if(p==='/config')return{server_host:'http://192.0.2.1:17843',server_host_status:'ok'};if(p==='/playlists')return[{id:2,name:'Fixture other',song_count:1},{id:1,name:'全部歌曲',song_count:2}];if(p==='/mina/devices')return new Promise((_,reject)=>f.rejectDevice=reject);if(p==='/auth/status')return[{id:'fixture'}];return[];};export const getPlaylistSongs=async id=>{f.requests.push('/playlists/'+id+'/songs');return f.songs;};export const post=async()=>{throw Error('unexpected write')},del=post,messageOf=e=>e.message,query=()=>'',postEnvelope=post,unwrap=v=>v;`;
const mono=`export const notify=(text,type)=>globalThis.miotEntryFixture.messages.push({text,type}),watchSpeakerStatus=async()=>()=>{};`;
const virtualModules={'./api':api,'../api':api,'./mono':mono,'../mono':mono,'../runtime':`import {reactive} from 'vue';export const navigation=reactive({page:'main',playerPopup:'',devicePickerOpen:false,editorOpen:false});export const closePage=()=>{},openPage=()=>{},isWebFRuntime=false,useNativeSlider=false,useNativeUI=false,useNativeList=false;`,'../covers':`import {ref} from 'vue';export const useSongCover=()=>({src:ref(''),onError:()=>{}});export const songCoverUrl=()=>'';`};
const built=await buildTrustedUI(entry,{virtualModules});
const vue=await readFile('node_modules/vue/dist/vue.global.prod.js','utf8');
let css=(await readFile('plugins/miot/ui/style.css','utf8'))+'\n'+(await readFile('plugins/miot/ui/mono-theme.css','utf8'))+'\n'+(built.files['ui.css']||'');
for(const name of ['material-icons-player.otf','miot-ui-icons.otf']){const data=(await readFile('plugins/miot/ui/assets/fonts/'+name)).toString('base64');css=css.replaceAll("url('./assets/fonts/"+name+"')","url(data:font/otf;base64,"+data+")");}
const init=String.raw`
const track=id=>({id,title:'Fixture song '+id,artist:'Demo',album:'Demo',duration:120});
globalThis.miotEntryFixture={requests:[],messages:[],songs:[track(1),track(2)]};
const fixture=instantiate({versions:VERSIONS,vue:Vue,'@deepseek-ai/cordis':{}});
Vue.createApp(fixture.App).mount('#app');
const wait=ms=>new Promise(r=>setTimeout(r,ms));const check=(x,msg)=>{if(!x)throw Error(msg);};
(async()=>{
 await fixture.initialize();await Vue.nextTick();await wait(180);
 const rows=()=>[...document.querySelectorAll('.song-row .song-title')].map(x=>x.textContent);
 check(fixture.state.deviceConnecting,'device list still pending');
 check(fixture.state.selectedPlaylistId==='1','all songs selected');
 check(rows().join('|')==='Fixture song 1|Fixture song 2','actual song rows visible before device returns');
 check(!document.getElementById('app').innerText.includes('选择歌单后开始播放'),'song-list placeholder gone');
 check(document.getElementById('app').innerText.includes('请选择播放设备'),'no speaker needed for catalogue');
 const list=document.querySelector('.sl-list-view-html');
 miotEntryFixture.rejectDevice(Error('fixture speaker offline')); await wait(120);await Vue.nextTick();
 check(!fixture.state.deviceConnecting,'device request resolved as error');check(fixture.state.songsError===''&&fixture.state.startupError==='','device error does not mark song list or startup as failed');
 check(document.querySelector('.sl-list-view-html')===list&&rows().length===2,'same song list retained after device failure');
 check(miotEntryFixture.messages.some(m=>m.text==='fixture speaker offline'),'device failure reported independently');
 fixture.disposeStore();document.body.dataset.result='PASS';
})().catch(e=>{fixture.disposeStore();document.body.dataset.result='FAIL:'+e.message;});
`;
const html='<!doctype html><html><head><meta charset="utf8"><style>'+css+'\nhtml,body,#app{height:100%;width:100%;margin:0;overflow:hidden}</style></head><body><div id="app" class="mono-client-miot"></div><script>'+vue+'</script><script>'+built.files['ui.mjs'].replace('export function instantiate','function instantiate')+'\n'+init.replace('VERSIONS',JSON.stringify(built.descriptor.sharedDependencies))+'</script></body></html>';
const target=path.join(stage,'fixture.html');await writeFile(target,html);
const chrome=process.env.MONO_TEST_CHROME||'C:/Program Files/Google/Chrome/Application/chrome.exe';
const run=spawnSync(chrome,['--headless=new','--disable-gpu','--disable-background-networking','--disable-extensions','--no-first-run','--no-default-browser-check','--user-data-dir='+path.join(stage,'chrome'),'--window-size=1083,738','--virtual-time-budget=3000','--dump-dom',pathToFileURL(target).href],{windowsHide:true,encoding:'utf8',timeout:30000,maxBuffer:8*1024*1024});if(run.error)throw run.error;assert.equal(run.status,0,run.stderr);const match=/data-result="([^"]+)"/.exec(run.stdout);assert.equal(match?.[1],'PASS',match?.[1]||run.stderr.slice(-1000));console.log('MIOT_ACTUAL_ENTRY_PAGE_OFFLINE_CATALOGUE_PASS: rows visible before device response and retained after failure');
