import assert from 'node:assert/strict';
import { readFile, writeFile, mkdtemp } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import path from 'node:path';

// Load the exact released-format Client archive. The native packer emits ZIP
// Stored entries without data descriptors. This fixture never opens real files.
const archive = await readFile(process.argv[2] ?? 'plugins/music-dedup/org.mono.music-dedup-1.0.2.mono-plugin');
const entries = new Map();
for (let offset = 0; archive.readUInt32LE(offset) === 0x04034b50;) {
  assert.equal(archive.readUInt16LE(offset + 6) & 8, 0);
  assert.equal(archive.readUInt16LE(offset + 8), 0);
  const size = archive.readUInt32LE(offset + 18), nameLength = archive.readUInt16LE(offset + 26), extraLength = archive.readUInt16LE(offset + 28);
  const name = archive.subarray(offset + 30, offset + 30 + nameLength).toString('utf8');
  const start = offset + 30 + nameLength + extraLength;
  entries.set(name, archive.subarray(start, start + size));
  offset = start + size;
}
assert.deepEqual([...entries.keys()].sort(), ['integrity.json', 'package.json', 'ui-build.json', 'ui.mjs']);
const pkg = JSON.parse(entries.get('package.json'));
const manifest = pkg.mono.plugin;
assert.deepEqual(manifest.modules.map(module => module.runtime), ['client']);
assert.ok(!manifest.permissions.some(permission => permission.startsWith('runtime.node') || permission.startsWith('runtime.host-js')));
assert.ok(!pkg.mono.host);
assert.deepEqual(pkg.mono.client.hostRequires.map(item => item.serviceId).sort(), ['mono.file-operations-host-service', 'mono.library-host-service', 'mono.track-info-host-service']);
const build = JSON.parse(entries.get('ui-build.json'));
assert.equal(createHash('sha256').update(entries.get('ui.mjs')).digest('hex'), build.files['ui.mjs']);
const rawFactory = entries.get('ui.mjs').toString('utf8');
assert.ok(!rawFactory.includes('org.mono.music-dedup.scan'));
const factory = rawFactory.replace('export function instantiate', 'function instantiate');
const vue = await readFile('node_modules/vue/dist/vue.global.prod.js', 'utf8');
const stage = await mkdtemp(path.resolve('.tmp/music-dedup-client-test-'));
const test = String.raw`
const check=(condition,message)=>{if(!condition)throw Error(message)};
const pause=()=>new Promise(r=>setTimeout(r,25));
const until=async fn=>{for(let i=0;i<80;i++){if(fn())return;await pause()}throw Error('Timed out waiting for fixture')};
const a='D:\\Test Music\\A.mp3',b='D:\\Test Music\\B.flac';
let tracks=[{id:1,path:a,title:' Fixture ',artist:['Artist'],duration:180},
{id:2,path:'d:\\test music\\a.MP3',title:'Fixture',artist:['Artist'],duration:180},
{id:3,path:b,title:'fixture',artist:['artist'],duration:180},
{id:4,path:'D:\\Test Music\\Other.mp3',title:'Different',artist:['Artist'],duration:180},
{id:5,path:'remote.example',sourceProviderId:'fixture.online',title:'Fixture',artist:['Artist'],duration:180}];
const calls=[];
let page, step='mount';
const gateway = {
  resolve(){throw Error('The known service must not be resolved before each call')},
  async call(service,method,params,options){
    check(options?.signal instanceof AbortSignal,'calls bound to page lifetime');
    calls.push({service,method,params});
    if(service==='mono.library-host-service'){
      if(method==='list')return tracks;
      if(method==='deleteLocalTrack'){tracks=tracks.filter(row=>row.id!==params.trackId);return null}
    }
    if(service==='mono.file-operations-host-service'){
      if(method==='stat')return{path:params.path,kind:'file',size:params.path===b?2048:1024,createdMs:1704110400000};
      if(method==='revealFile')return null;
    }
    if(service==='mono.track-info-host-service'&&method==='readAudioInfo')return{containerFormat:params.request.path===b?'flac':'mp3',bitrateKbps:params.request.path===b?900:320,sampleRateHz:44100,lossless:params.request.path===b,durationSeconds:180};
    throw Error('Unexpected RPC '+service+'.'+method);
  }
};
const context={
  get(name){if(name==='mono.remote-client')return gateway;if(name==='mono.slots')return{whenDeclared(slot,register){check(slot==='main.page','existing slot');register({register(entry){page=entry.component;return()=>{}}});return()=>{}}};throw Error('Unexpected dependency '+name)},
  effect(fn){const release=fn();return typeof release==='function'?release:()=>{}}
};
const plugin=instantiate({versions:VERSIONS,vue:Vue,'@deepseek-ai/cordis':{}});
plugin.apply(context);check(page,'Client registers page directly');
const app=Vue.createApp(page);app.mount('#app');
(async()=>{
  await until(()=>document.querySelector('#app > div')?.shadowRoot);
  const shadow=document.querySelector('#app > div').shadowRoot;
  step='scan';const scan=shadow.querySelector('#scan');check(scan&&!scan.disabled,'scan ready');scan.click();
  await until(()=>!scan.disabled&&shadow.querySelectorAll('#results article').length===2);
  check(shadow.querySelector('#results details')&&shadow.querySelector('article.recommended .path').textContent===b,'lossless recommendation preserved');
  const text=shadow.querySelector('#results').textContent;
  check(text.includes('2 KiB')&&text.includes('1 KiB')&&text.includes('900 kbps')&&text.includes('44.1 kHz'),'file size and codec metadata rendered');
  check(text.includes('\u521b\u5efa\u65f6\u95f4')&&text.includes('2024'),'creation timestamp rendered');
  const stats=calls.filter(x=>x.method==='stat');check(stats.length===2&&stats.some(x=>x.params.path===a)&&stats.some(x=>x.params.path===b),'only original duplicate paths stat-ed');
  check(calls.filter(x=>x.method==='readAudioInfo').length===2&&calls.filter(x=>x.method==='list').length===1,'existing track information and library services');
  step='reveal';const recommended=shadow.querySelector('article.recommended');
  const reveal=[...recommended.querySelectorAll('button')].find(x=>x.textContent==='\u5b9a\u4f4d\u6587\u4ef6');reveal.click();
  await until(()=>calls.some(x=>x.method==='revealFile'));check(calls.find(x=>x.method==='revealFile').params.path===b,'reveal exact file path');
  step='delete';const remove=recommended.querySelector('.danger');const dialog=shadow.querySelector('#delete-dialog');remove.click();check(dialog.open,'delete confirmation displayed');
  let closed=0;dialog.addEventListener('close',()=>closed++);
  async function finishDialog(selector, expected){
    const before=closed;shadow.querySelector(selector).click();
    check(!dialog.open&&dialog.returnValue===expected,'native dialog closed with expected choice');
    await pause();
    // Chrome's dump-dom virtual-time clock can suspend native dialog close
    // event delivery. Flush that event only if the actual button closed it.
    if(closed===before)dialog.dispatchEvent(new Event('close'));
    await pause();
  }
  await finishDialog('#delete-cancel','cancel');check(!calls.some(x=>x.method==='deleteLocalTrack'),'cancel does not delete');
  remove.click();check(dialog.open,'second delete confirmation');await finishDialog('#delete-confirm','delete');
  await until(()=>!scan.disabled&&calls.filter(x=>x.method==='list').length===2);
  check(calls.filter(x=>x.method==='deleteLocalTrack').length===1&&calls.find(x=>x.method==='deleteLocalTrack').params.trackId===3,'confirmation uses existing deleteLocalTrack');
  check(shadow.querySelectorAll('#results article').length===0,'results refresh after deletion');
  app.unmount();document.body.dataset.result='PASS';
})().catch(error=>{document.body.dataset.trace=JSON.stringify(calls.map(x=>x.method));document.body.dataset.result='FAIL:'+step+':'+error.message});
`;
const html = '<!doctype html><html><head><meta charset="utf-8"><style>html,body,#app{width:100%;height:100%;margin:0}</style></head><body><div id="app"></div><script>' + vue + '</script><script>' + factory + '\n' + test.replace('VERSIONS', JSON.stringify(build.sharedDependencies)) + '</script></body></html>';
const target = path.join(stage, 'fixture.html');await writeFile(target,html);
const chrome=process.env.MONO_TEST_CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const run=spawnSync(chrome,['--headless=new','--disable-gpu','--disable-background-networking','--disable-extensions','--no-first-run','--no-default-browser-check','--user-data-dir='+path.join(stage,'chrome'),'--window-size=1000,740','--virtual-time-budget=5000','--dump-dom',pathToFileURL(target).href],{windowsHide:true,encoding:'utf8',timeout:30000,maxBuffer:8*1024*1024});
if(run.error)throw run.error;
assert.equal(run.status,0,run.stderr);
const result=/data-result="([^"]+)"/.exec(run.stdout)?.[1];assert.equal(result,'PASS',(result||run.stderr.slice(-800))+' '+(/data-trace="([^"]+)"/.exec(run.stdout)?.[1]||''));
console.log('DEDUP_CLIENT_ONLY_PACKAGED_PAGE_SCAN_REVEAL_DELETE_PASS');
