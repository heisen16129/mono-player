import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'vite';
import vue from '@vitejs/plugin-vue';

// Render the actual built-in contribution through Mono's real slot registry.
// No running Mono host, user data, or audio device is required.
const legacy = process.env.MONO_TEST_EQUALIZER_LEGACY_SLOT_PROPS === '1';
process.env.NODE_ENV = 'development';
await mkdir('.tmp', { recursive: true });
const stage = await mkdtemp(path.resolve('.tmp/equalizer-slot-test-'));
const source = path.resolve('src/mono-web/src/plugins').replaceAll('\\', '/');
const entry = path.join(stage, 'entry.ts');
await writeFile(entry, `
import { createApp, h, ref } from 'vue';
import { apply } from ${JSON.stringify(source + '/audio-effects/index.ts')};
import { neutralEffects } from ${JSON.stringify(source + '/audio-effects/components/equalizerModel.ts')};
import { createSlotRegistry, applicationSlotOwner } from ${JSON.stringify(source + '/ui-slots/registry.ts')};
const check=(value,message)=>{if(!value)throw Error(message)};
const pause=(ms=20)=>new Promise(r=>setTimeout(r,ms));
const until=async(fn,message)=>{for(let i=0;i<100;i++){if(fn())return;await pause()}throw Error(message)};
const warnings=[];const cleanups=[];let settings={enabled:true,gains:Array(10).fill(0),effects:neutralEffects()}, updates=0;
const clone=value=>JSON.parse(JSON.stringify(value));
const registry=createSlotRegistry({'player.actions':{kind:'list'},'shell.settings-overlays':{kind:'list'},'audio-effects.panels':{kind:'keyed'}});
const owner=applicationSlotOwner(registry);
const remote={activate:async()=>clone(settings),read:async()=>clone(settings),update:async value=>{settings=clone(value);updates++;return clone(settings)},registerProcessor:async()=>null,$close:async()=>{}};
const context={remote:{$mount:async()=>remote},'mono.slots':registry,'mono.base.dialog':{},get:()=>({call:async()=>({instanceId:'fixture'})}),provide(){},effect(fn){const cleanup=fn();if(typeof cleanup==='function')cleanups.push(cleanup);}};
(async()=>{
 await apply(context);
 const scene=ref('dock'), track=ref({id:'first'});
 const entries=()=>registry.resolve(owner,'player.actions',{track:track.value,isPlaying:true,locale:'zh-CN',scene:scene.value});
 const app=createApp({render:()=>h('div',entries().map(entry=>h(entry.component,{...entry.bindings,key:entry.id})))});
 app.config.warnHandler=message=>{if(message.includes('Extraneous non-props attributes'))warnings.push(message)};
 app.mount('#app');
 const trigger=()=>document.querySelector('.equalizer-trigger');const panel=()=>document.querySelector('.player-equalizer-panel');
 check(trigger()&&panel(),'actual equalizer trigger and teleported panel rendered');
 scene.value='lyrics';track.value={id:'second'};await pause();
 trigger().click();await until(()=>panel().matches(':popover-open')&&panel().querySelectorAll('.fader input').length===10&&!panel().querySelector('input[type=checkbox]').disabled,'equalizer popover opens with ten bands');
 const checkbox=panel().querySelector('input[type=checkbox]');check(checkbox.checked,'enabled state loaded from service');checkbox.click();await until(()=>updates===1&&!settings.enabled,'toggle forwarded to existing equalizer service');
 const fader=panel().querySelector('.fader input');fader.value='3.2';fader.dispatchEvent(new Event('input',{bubbles:true}));await until(()=>settings.gains[0]===3.2,'gain forwarded to existing equalizer service');
 trigger().click();await until(()=>!panel().matches(':popover-open'),'popover closes');
 scene.value='dock';await pause();
 check(!warnings.length,warnings.join('; '));check(Object.keys(entries()[0].bindings).length===0,'unused scene and track props must not reach contribution');
 app.unmount();for(const cleanup of cleanups.reverse())await cleanup();registry.dispose();document.body.dataset.result='PASS';
})().catch(error=>{document.body.dataset.result='FAIL:'+error.message});
`);
await build({configFile:false,logLevel:'error',mode:'development',plugins:[vue(), ...(legacy?[{name:'reproduce-legacy-equalizer-slot-props',enforce:'pre',transform(code,id){if(id.replaceAll('\\','/').endsWith('/audio-effects/index.ts'))return code.replace('component: playerAction, inheritSlotProps: false,','component: playerAction,');}}]:[])],define:{'process.env.NODE_ENV':JSON.stringify('development')},build:{target:'es2022',minify:false,lib:{entry,name:'MonoEqualizerTest',formats:['iife'],fileName:()=> 'fixture.js'},outDir:stage,emptyOutDir:false}});
const page=path.join(stage,'fixture.html');await writeFile(page,'<!doctype html><meta charset="utf-8"><body><div id="app"></div><script src="fixture.js"></script></body>');
const chrome=process.env.MONO_TEST_CHROME||'C:/Program Files/Google/Chrome/Application/chrome.exe';
const result=spawnSync(chrome,['--headless=new','--disable-gpu','--disable-extensions','--no-first-run','--enable-logging=stderr','--user-data-dir='+path.join(stage,'chrome'),'--virtual-time-budget=30000','--dump-dom',pathToFileURL(page).href],{windowsHide:true,encoding:'utf8',timeout:50000,maxBuffer:8*1024*1024});
if(result.error)throw result.error;
assert.equal(result.status,0,result.stderr);const status=/data-result="([^"]+)"/.exec(result.stdout)?.[1];
if(legacy){assert.match(status??'',/FAIL:Extraneous non-props attributes \(track, isPlaying, locale, scene\)/);console.log('EQUALIZER_LEGACY_SLOT_WARNING_REPRODUCED');}
else {assert.equal(status,'PASS',status||result.stderr);console.log('EQUALIZER_SLOT_PROPS_POPOVER_AND_CONTROLS_PASS');}
