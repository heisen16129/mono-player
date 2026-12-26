import assert from 'node:assert/strict';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import { buildTrustedUI } from './build-trusted-ui.mjs';

const stage = path.resolve('.tmp', 'miot-fullscreen-layout-test-112');
await mkdir(stage, { recursive: true });
const entry = path.join(stage, 'fixture.ts');
const componentPath = path.relative(stage, path.resolve('plugins/miot/ui/views/FullscreenPlayer.vue')).replaceAll('\\', '/');
await writeFile(entry, `import App from ${JSON.stringify(componentPath)}; export { App }; export { displayPlayerPosition, state, calls } from '../store';`);
const cover = 'data:image/svg+xml;base64,' + Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="360" height="360"><rect width="360" height="360" fill="#34455c"/><rect x="28" y="28" width="304" height="304" rx="12" fill="#58758d"/><circle cx="180" cy="180" r="96" fill="#d1e4ee"/><circle cx="180" cy="180" r="32" fill="#34455c"/></svg>').toString('base64');
const virtualModules = {
  '../store': `import { reactive, ref } from 'vue';
    export const state=reactive({player:{current_song:{id:1,title:'Demo track',artist:'Fixture',album:'Demo album'},duration:180,position:36,is_playing:true,play_mode:'order',speed:1,volume:40,playlist_id:1},playerBusy:false,currentAccountId:'test',currentDeviceId:'test',songs:[],selectedPlaylistId:'1'});
    export const displayPlayerPosition=ref(36), playerBuffering=ref(false);
    export const calls=[]; export const confirmAction=async()=>({confirmed:false}), notify=()=>{}, playerAction=async(path)=>{calls.push(['play',path]);return true}, playerCommand=async()=>{}, seekPlayer=async(value)=>{calls.push(['seek',value])}, setPlayMode=async(mode)=>{calls.push(['mode',mode]);state.player.play_mode=mode}, setPlaybackSpeed=async()=>{}, setVolume=async(value)=>{calls.push(['volume',value]);state.player.volume=value};`,
  '../runtime': `import { reactive } from 'vue'; export const navigation=reactive({page:'player',playerPopup:''}); export const closePage=()=>{},openPage=()=>{},isWebFRuntime=false,useNativeSlider=false,useNativeUI=false;`,
  '../mono': `export async function parseLyrics(){return Array.from({length:45},(_,i)=>({time:i*3,text:'Fixture lyric line '+(i+1)}));}`,
  '../covers': `import {ref} from 'vue'; export function useSongCover(){return{src:ref(${JSON.stringify(cover)}),onError:()=>{}}} export function songCoverUrl(){return ${JSON.stringify(cover)}};`,
  '../api': `export async function get(p){if(p.startsWith('/track-details'))return{lyrics:{lyrics:[{format:'lrc',content:'test'}]}};if(p.includes('favorite'))return{is_favorited:false};return{active:false,mode:'time',remaining:0,total:0}};export const post=async(p)=>p.includes('favorite/toggle')?{is_favorited:true}:{},messageOf=e=>String(e),query=()=>'';`,
};
const built = await buildTrustedUI(entry, { virtualModules });
const vue = await readFile('node_modules/vue/dist/vue.global.prod.js', 'utf8');
let css = process.env.MONO_MIOT_BUILT_CSS
  ? (await readFile(process.env.MONO_MIOT_BUILT_CSS,'utf8')) + '\n' + (built.files['ui.css'] || '')
  : (await readFile('plugins/miot/ui/style.css','utf8')) + '\n' + (await readFile('plugins/miot/ui/mono-theme.css','utf8')) + '\n' + (built.files['ui.css'] || '');
for (const name of ['material-icons-player.otf','miot-ui-icons.otf']) {
  const data=(await readFile('plugins/miot/ui/assets/fonts/'+name)).toString('base64');
  css=css.replaceAll("url('./assets/fonts/"+name+"')","url(data:font/otf;base64,"+data+")");
}
const factory=built.files['ui.mjs'].replace('export function instantiate','function instantiate');
const test = String.raw`
const fixture=instantiate({versions:VERSIONS,vue:Vue,'@deepseek-ai/cordis':{}});
Vue.createApp(fixture.App).mount('#app');
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const check=(value,label)=>{if(!value)throw Error(label);};
const center=e=>{const r=e.getBoundingClientRect();return{x:r.left+r.width/2,y:r.top+r.height/2,left:r.left,right:r.right}};
(async()=>{
  await Vue.nextTick(); await wait(150);
  const desktop=innerWidth>=600;
  const transport=document.querySelector('.fullscreen-controls');
  const playback=document.querySelector('.fullscreen-playback');
  const cover=document.querySelector(desktop?'.fullscreen-cover-frame-desktop':'.fullscreen-mobile-slide .fullscreen-cover-frame');
  const meta=document.querySelector('.fullscreen-song-meta');
  const actions=document.querySelector('.fullscreen-song-actions');
  const progress=document.querySelector('.player-full-progress');
  const volume=document.querySelector('.player-volume-inline');
  const tools=document.querySelector('.fullscreen-tools');
  const controls=[...transport.children,...actions.children,...tools.children].map(center);
  const rect=e=>e.getBoundingClientRect();
  const playbackBounds=rect(playback);
  check(transport.children.length===3,'exactly three transport controls');
  check(actions.children.length===1,'only favorite next to metadata');
  check(tools.children.length===4,'play mode, speed, timer and queue retained');
  check(!document.querySelector('[title="从歌单删除"]'),'no deletion action in lyrics page');
  check(tools.children[0].querySelector('button')?.title==='顺序播放','play mode is leftmost tool');
  check(meta.textContent.includes('Fixture · Demo album'),'artist and album are combined');
  check(Math.abs(rect(cover).width-rect(cover).height)<2 && rect(cover).height>0,'cover remains square and visible');
  check(rect(cover).bottom<=rect(meta).top,'cover above song information');
  check(rect(meta).right<=rect(actions).left+1,'song information and actions share one row');
  check(rect(actions).bottom<=rect(progress).top,'progress below song heading');
  check(rect(progress).bottom<=rect(transport).top,'progress above three transport controls');
  check(rect(transport).bottom<=rect(volume).top,'inline volume below transport');
  check(Math.abs(controls[1].x-(playbackBounds.left+playbackBounds.right)/2)<2,'centered play control');
  check(Math.max(...controls.slice(0,3).map(x=>x.y))-Math.min(...controls.slice(0,3).map(x=>x.y))<=1,'three transport controls share one row');
  check([...transport.children,...actions.children,volume].every(x=>rect(x).left>=playbackBounds.left-1 && rect(x).right<=playbackBounds.right+1),'left controls do not overflow');
  const times=progress.querySelectorAll('.player-progress-time');
  const heading=document.querySelector('.fullscreen-song-heading');
  const art=rect(cover);
  const sameEdges=e=>Math.abs(rect(e).left-art.left)<1.5 && Math.abs(rect(e).right-art.right)<1.5;
  check(sameEdges(heading) && sameEdges(progress),'cover, metadata and progress share exact left and right edges');
  const volumeButton=volume.querySelector('button');
  const volumeValue=volume.querySelector('.player-volume-value');
  const volumeSlider=volume.querySelector('.sl-slider-wrap');
  const volumeAligned=()=>sameEdges(volume) &&
    Math.abs(rect(volumeButton).left-art.left)<1.5 &&
    Math.abs(rect(volumeValue).right-art.right)<1.5 &&
    rect(volumeSlider).left>=rect(volumeButton).right &&
    rect(volumeSlider).right<=rect(volumeValue).left &&
    rect(volumeSlider).width>0;
  check(volumeAligned(),'volume button, slider and percentage share cover edges without overflow');
  check(sameEdges(progress.querySelector('.player-seek-track')),'visible progress rail aligns to cover edges');
  check(Math.abs(rect(times[0]).left-art.left)<1.5 && Math.abs(rect(times[1]).right-art.right)<1.5, 'time labels align to cover edges');
  fixture.state.player.is_playing=false; await Vue.nextTick();
  check(sameEdges(heading) && sameEdges(progress) && volumeAligned(),'paused state keeps alignment');
  fixture.state.player.is_playing=true; await Vue.nextTick();
  check(sameEdges(heading) && sameEdges(progress) && volumeAligned(),'playing state keeps alignment');
  check(rect(volume).height>0 && volume.textContent.includes('40%'),'volume percentage shown');
  check(rect(volume).bottom<=innerHeight && rect(tools).bottom<=innerHeight,'controls remain inside viewport');
  // Real handlers with synthetic state, not physical audio playback.
  transport.children[0].click(); transport.children[1].click(); transport.children[2].click();
  check(fixture.calls.filter(x=>x[0]==='play').map(x=>x[1]).join(',')==='/player/previous,/player/toggle,/player/next','existing transport actions invoked');
  actions.children[0].click(); await Vue.nextTick(); await wait(40);
  check(actions.children[0].getAttribute('title')==='取消收藏','favorite action works');
  tools.children[0].querySelector('button').click(); await Vue.nextTick(); await wait(40);
  let mode=document.querySelector('[aria-label="播放模式"]');
  check(!!mode && mode.getBoundingClientRect().height>0,'original play mode menu opens');
  const expectedMenuLeft=Math.max(16,Math.min(center(tools.children[0]).x-rect(mode).width/2,innerWidth-rect(mode).width-16));
  check(Math.abs(rect(mode).left-expectedMenuLeft)<2,'play mode menu stays aligned to original anchor');
  check(rect(mode).top>=15 && rect(mode).bottom<=innerHeight-15,'play mode menu fits short viewport');

  mode.querySelectorAll('[role="menuitemradio"]')[1].click(); await Vue.nextTick();
  check(fixture.calls.some(x=>x[0]==='mode'&&x[1]==='loop'),'play mode handler invoked');
  const seek=progress.querySelector('input'); seek.value='80'; seek.dispatchEvent(new Event('input',{bubbles:true})); seek.dispatchEvent(new Event('change',{bubbles:true}));
  check(fixture.calls.some(x=>x[0]==='seek'&&x[1]===80),'existing seek handler invoked');
  const slider=volume.querySelector('input'); slider.value='65'; slider.dispatchEvent(new Event('input',{bubbles:true})); await Vue.nextTick();
  check(volume.textContent.includes('65%') && !fixture.calls.some(x=>x[0]==='volume'),'volume preview updates before committing');
  slider.dispatchEvent(new Event('change',{bubbles:true})); await Vue.nextTick();
  check(fixture.calls.some(x=>x[0]==='volume'&&x[1]===65),'existing volume handler called on release');
  volume.querySelector('button').click(); await Vue.nextTick();
  check(volume.textContent.includes('0%') && fixture.calls.some(x=>x[0]==='volume'&&x[1]===0),'mute works');
  volume.querySelector('button').click(); await Vue.nextTick();
  check(volume.textContent.includes('65%'),'unmute restores previous volume');
  check(volumeAligned(),'volume remains aligned after mute and unmute');
  fixture.state.player.volume=100; await Vue.nextTick();
  check(volume.textContent.includes('100%') && volumeAligned(),'100 percent stays within cover edges');
  check(rect(tools).top>=rect(volume).bottom,'remaining icons placed below inline volume');
  check(rect(tools).left>=playbackBounds.left-1 && rect(tools).right<=playbackBounds.right+1,'all utilities within left playback group');
  if(!desktop) document.querySelectorAll('.fullscreen-page-indicator button')[1].click();
  const panel=document.querySelector(desktop?'.fullscreen-lyrics-desktop':'.fullscreen-mobile-slide.fullscreen-lyrics-panel');
  await Vue.nextTick(); await wait(160);
  check(panel.clientHeight>0 && panel.scrollHeight>panel.clientHeight,'lyrics panel scrolls');
  const calls=[];
  const nativeScroll=panel.scrollTo.bind(panel);
  panel.scrollTo=opts=>{calls.push(opts);nativeScroll({...opts,behavior:'instant'});};
  // Manually scroll away from the active line; timestamps continue to advance.
  panel.dispatchEvent(new WheelEvent('wheel',{deltaY:-160,bubbles:true}));
  panel.scrollTop=135;
  panel.dispatchEvent(new Event('scroll'));
  const manual=panel.scrollTop;
  fixture.displayPlayerPosition.value=48;
  await Vue.nextTick(); await wait(300);
  check(Math.abs(panel.scrollTop-manual)<1,'next lyric does not interrupt manual position');
  check(calls.filter(x=>x.behavior==='smooth').length===0,'no forced follow during gesture hold');
  await wait(1000);
  panel.dispatchEvent(new WheelEvent('wheel',{deltaY:120,bubbles:true}));
  panel.scrollTop=240;
  panel.dispatchEvent(new Event('scroll'));
  fixture.displayPlayerPosition.value=63;
  await Vue.nextTick(); await wait(300);
  check(Math.abs(panel.scrollTop-240)<1,'subsequent wheel restarts idle timer');
  await wait(5100);
  check(calls.some(x=>x.behavior==='smooth'),'automatic follow resumes after idle');
  const active=panel.querySelector('.lyric-line.active').getBoundingClientRect();
  const bounds=panel.getBoundingClientRect();
  check(Math.abs((active.top+active.bottom)/2-(bounds.top+bounds.bottom)/2)<4,'active lyric centered relative to scrolling panel');
  document.body.dataset.result='PASS';
  document.body.dataset.geometry=JSON.stringify({cover:[art.left,art.right],volume:[rect(volume).left,rect(volume).right],controls:controls.map(x=>[Math.round(x.x),Math.round(x.y)])});
})().catch(error=>{document.body.dataset.result='FAIL:'+error.message;});
`;
const html = '<!doctype html><html><head><meta charset="utf-8"><style>'+css+'\nhtml,body,#app{height:100%;width:100%;margin:0;overflow:hidden}</style></head><body><div id="app" class="mono-client-miot"></div><script>'+vue+'</script><script>'+factory+'\n'+test.replace('VERSIONS', JSON.stringify(built.descriptor.sharedDependencies))+'</script></body></html>';
const target=path.join(stage,'fixture.html');
await writeFile(target,html);
const chrome=process.env.MONO_TEST_CHROME||'C:/Program Files/Google/Chrome/Application/chrome.exe';
for (const [name,width,height] of [['desktop',1083,738],['compact',680,740],['short',680,480],['mobile',500,840],['mobile-short',500,540]]) {
  const run=spawnSync(chrome,[
    '--headless=new','--disable-gpu','--disable-background-networking','--disable-extensions','--no-first-run','--no-default-browser-check',
    '--user-data-dir='+path.join(stage,'chrome-'+name),'--window-size='+width+','+height,
    '--virtual-time-budget=9500','--dump-dom','--screenshot='+path.join(stage,name+'.png'),pathToFileURL(target).href,
  ],{windowsHide:true,encoding:'utf8',timeout:45000,maxBuffer:8*1024*1024});
  if(run.error)throw run.error;
  assert.equal(run.status,0,run.stderr);
  const match=/data-result="([^"]+)"/.exec(run.stdout);
  assert.equal(match?.[1],'PASS',name+': '+(match?.[1]||run.stderr.slice(-800)));
  console.log('MIOT_FULLSCREEN_'+name.toUpperCase()+'_PASS',/data-geometry="([^"]+)"/.exec(run.stdout)?.[1]);
}
