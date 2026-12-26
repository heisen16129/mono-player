import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'vite';
import vue from '@vitejs/plugin-vue';

await mkdir('.tmp',{recursive:true});
const stage=await mkdtemp(path.resolve('.tmp/playback-cancel-ui-'));
const src=path.resolve('src/mono-web/src').replaceAll('\\','/');
const entry=path.join(stage,'entry.ts');
await writeFile(entry,`
import {createApp,h,shallowRef} from 'vue';
import TransportAction from ${JSON.stringify(src+'/plugins/playback-queue/TransportAction.vue')};
import {HostCallError} from ${JSON.stringify(src+'/plugins/connection/client.ts')};
import {NOTIFICATIONS_SERVICE} from ${JSON.stringify(src+'/plugin-host/ui/context.ts')};
import {isPlaybackCancelled} from ${JSON.stringify(src+'/plugins/playback/utils/playback.ts')};
const messages=[];let mode='cancel',pending=[];
const service={
 next:()=>mode==='rapid'?new Promise((resolve,reject)=>pending.push({resolve,reject})):
  Promise.reject(new HostCallError(mode==='cancel'?'CANCELLED':'SERVICE_UNAVAILABLE','Playback request was replaced.')),
 previous:()=>Promise.reject(new HostCallError('CANCELLED','This request was superseded'))
};
const app=createApp({render:()=>h('div',[h(TransportAction,{service,action:'next',track:{id:1}}),h(TransportAction,{service,action:'previous',track:{id:1}})])});
app.provide(NOTIFICATIONS_SERVICE,shallowRef({showNotification(message){messages.push(message)}}));
app.mount('#app');
const wait=()=>new Promise(r=>setTimeout(r,20));
const check=(value,message)=>{if(!value)throw Error(message)};
(async()=>{
 const next=document.querySelector('[aria-label=Next]'),previous=document.querySelector('[aria-label=Previous]');
 check(next && previous,'transport buttons exist');
 check(isPlaybackCancelled(new HostCallError('CANCELLED','unrelated text')),'structured code recognized');
 check(!isPlaybackCancelled(new HostCallError('SERVICE_UNAVAILABLE','Playback request was replaced.')),'English message does not hide real failure');
 next.click();await wait();previous.click();await wait();check(messages.length===0,'cancelled next/previous must be silent');
 mode='failure';next.click();await wait();check(messages.length===1 && messages[0].type==='error','real service failure must be shown');
 mode='rapid';next.click();next.click();await wait();check(pending.length===2,'two actions dispatched');
 pending[0].reject(new HostCallError('CANCELLED','Playback request was replaced.'));
 pending[1].resolve();await wait();check(messages.length===1,'old request must not report a failure');
 app.unmount();document.body.dataset.result='PASS';
})().catch(error=>{document.body.dataset.result='FAIL:'+error.message});
`);
await build({configFile:false,logLevel:'error',mode:'development',plugins:[vue()],define:{'process.env.NODE_ENV':JSON.stringify('development')},build:{target:'es2022',minify:false,lib:{entry,name:'MonoPlaybackCancelTest',formats:['iife'],fileName:()=> 'fixture.js'},outDir:stage,emptyOutDir:false}});
const page=path.join(stage,'fixture.html');await writeFile(page,'<!doctype html><meta charset="utf-8"><body><div id="app"></div><script src="fixture.js"></script></body>');
const chrome=process.env.MONO_TEST_CHROME||'C:/Program Files/Google/Chrome/Application/chrome.exe';
const result=spawnSync(chrome,['--headless=new','--disable-gpu','--disable-extensions','--no-first-run','--user-data-dir='+path.join(stage,'chrome'),'--virtual-time-budget=15000','--dump-dom',pathToFileURL(page).href],{windowsHide:true,encoding:'utf8',timeout:40000,maxBuffer:8*1024*1024});
if(result.error)throw result.error;
assert.equal(result.status,0,result.stderr);
const status=/data-result="([^"]+)"/.exec(result.stdout)?.[1];
assert.equal(status,'PASS',result.stdout+'\n'+result.stderr);
console.log('MONO_PLAYBACK_CANCELLED_UI_PASS: actual next/previous components ignore CANCELLED; identical message with real error is shown; rapid replacement is silent');
