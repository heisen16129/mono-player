import assert from 'node:assert/strict';
import { readFile, writeFile, mkdtemp, mkdir } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import path from 'node:path';

const archive = await readFile(process.argv[2] ?? 'plugins/stem-separation/org.mono.stem-separation-1.0.4.mono-plugin');
const entries = new Map();
for(let offset=0;archive.readUInt32LE(offset)===0x04034b50;){
  assert.equal(archive.readUInt16LE(offset+6)&8,0);assert.equal(archive.readUInt16LE(offset+8),0);
  const size=archive.readUInt32LE(offset+18),nameLength=archive.readUInt16LE(offset+26),extraLength=archive.readUInt16LE(offset+28);
  const start=offset+30+nameLength+extraLength;
  entries.set(archive.subarray(offset+30,offset+30+nameLength).toString('utf8'),archive.subarray(start,start+size));offset=start+size;
}
assert.deepEqual([...entries.keys()].sort(),['integrity.json','package.json','ui-build.json','ui.css','ui.mjs']);
const pkg=JSON.parse(entries.get('package.json')), build=JSON.parse(entries.get('ui-build.json'));
assert.deepEqual(pkg.mono.plugin.modules.map(x=>x.runtime),['client']);
assert.ok(!pkg.mono.plugin.permissions.some(x=>x.startsWith('runtime.node')||x.startsWith('runtime.host-js')));
assert.deepEqual(pkg.mono.client.hostRequires.map(x=>x.serviceId).sort(),['mono.audio-effects-host-service','mono.file-operations-host-service','mono.file-storage-host-service','mono.playback-host-service','mono.subprocess']);
assert.equal(createHash('sha256').update(entries.get('ui.mjs')).digest('hex'),build.files['ui.mjs']);
const source=entries.get('ui.mjs').toString();assert.ok(!source.includes('org.mono.stem-separation.control'));assert.ok(!source.toLowerCase().includes('powershell.exe'));
const factory=source.replace('export function instantiate','function instantiate');
const vue=await readFile('node_modules/vue/dist/vue.global.js','utf8');
await mkdir('.tmp',{recursive:true});
const stage=await mkdtemp(path.resolve('.tmp/stem-client-test-'));
const test=String.raw`
const check=(condition,message)=>{if(!condition)throw Error(message)};
const pause=(ms=25)=>new Promise(r=>setTimeout(r,ms));
const until=async (fn,label)=>{for(let i=0;i<800;i++){if(fn())return;await pause()}throw Error('Timed out: '+label)};
const root='D:\\Mono\\data\\plugin-data\\org.mono.stem-separation', output=root+'\\output',folder='D:\\Fixture Music',a=folder+'\\A.wav',sub=folder+'\\sub',b=sub+'\\B.flac';
const python=root+'\\environment\\venv\\Scripts\\python.exe',systemPython='C:\\Python312\\python.exe';
const uv='C:\\Fixture\\uv.exe',nvidia='C:\\Windows\\System32\\nvidia-smi.exe';
const wheelPaths=['torch','torchaudio'].map(p=>root+'\\environment\\wheels\\'+p+'-2.5.1+cu124-cp312-cp312-win_amd64.whl');
const calls=[],procs=new Map();const prepareMode=window.__prepareMode,cudaMode=window.__cudaMode,voicePrepareMode=window.__voicePrepareMode;let modelCached=!prepareMode,cudaInstalled=false,voiceCached=!voicePrepareMode,voiceRuntimeInstalled=!voicePrepareMode;let pid=0,selectionId=0,selectionKind='folders',activeSelection=null,page,playerAction,step='mount',longJobs=false,mixPrepared=false;
const file=(path,kind='file')=>({path,name:path.split('\\').pop(),kind,size:100,modifiedMs:1,createdMs:1});
const stemIds=['drums','bass','guitar','piano','other','lead_vocals','backing_vocals'];const stemGains=()=>stemIds.map(id=>mix.gains[id]).join(',');const mix={source:a,status:'original',tracks:[],format:null,gains:{},bypass:true,mixProtocol:1,supportsStreaming:true,streamChunkSeconds:4,provider:null,streamSession:null,segments:[]};let clockPosition=0,selectedSource=a,generation=1,onlineReady=false,playbackBlocked=false,pcmFailures=0,loadTimeout=false,deadlineCount=0;const onlineSource='https://fixture.invalid/already-cached-audio';const streamRequests=[],windows=new Map();const copy=v=>JSON.parse(JSON.stringify(v));const sourceKey=()=> (selectedSource===a?'a':selectedSource===b?'b':'c').repeat(64);
const state=p=>({processId:p.id,pid:p.number,phase:p.finished?'exited':'running',treeExited:p.finished,exitCode:p.finished?(p.terminated||p.error?1:0):null,generation:1,stdout:{eof:p.finished},stderr:{eof:p.finished}});
function finish(p){if(!p.finished){p.finished=true;p.stdout=p.expected;p.stderr=''}}
const gateway={async call(service,method,params){
  calls.push({service,method,params});
  if(playbackBlocked&&['readCurrent','readState','readCurrentPcm','getMix'].includes(method)){deadlineCount++;throw new DOMException('Request deadline exceeded','TimeoutError');}
  if(service==='mono.file-storage-host-service'){check(method==='getPluginDataDirectory','host owns plugin data path');return {path:root};}
  if(service==='mono.subprocess'){
    if(method==='resolveExecutable'){
      const cmd=params.command;
      if(cmd==='python.exe'||cmd===systemPython)return{executable:systemPython};
      if(cmd===python)return{executable:python};if((cudaMode||voicePrepareMode)&&(cmd==='uv'||cmd===uv))return{executable:uv};if(cudaMode&&(cmd==='nvidia-smi.exe'||cmd===nvidia))return{executable:nvidia};throw Error('fixture executable missing: '+cmd);
    }
    if(method==='spawn'){
      const spec=params.spec,id='process-'+(++pid),p={id,number:pid,stdout:'',stderr:'',input:'',expected:'',finished:false,kind:'',claimed:false};
      if(cudaMode&&spec.executable===nvidia){p.kind='driver';p.expected='610.88\n';finish(p);procs.set(id,p);return state(p)}
      if(spec.executable===uv&&spec.args.includes('--target')){p.kind='voice-runtime';check(spec.args.some(arg=>arg.endsWith('voice-split-runtime\\cpu'))&&spec.args.includes('onnxruntime==1.20.0'),'isolated ONNX runtime target');check(!spec.args.some(arg=>arg.startsWith('torch==')),'does not replace PyTorch');voiceRuntimeInstalled=true;finish(p);procs.set(id,p);return state(p)}
      if(cudaMode&&spec.executable===uv){p.kind='pip';check(wheelPaths.every(wheel=>spec.args.includes(wheel)),'uv installs both verified local wheels');check(!spec.args.some(arg=>arg.startsWith('torch==')),'no second torch download');cudaInstalled=true;finish(p);procs.set(id,p);return state(p)}
      check(spec.executable===python||spec.executable===systemPython,'only Python and the existing setup utilities are launched');
      p.request=spec.args[4]&&spec.args[4].startsWith('{')?JSON.parse(spec.args[4]):null;p.kind=spec.args[4]==='--persistent'?'resident':p.request?.action||'check';p.deviceProbe=spec.args[4]==='--probe-device';p.modelCheck=spec.args[4]==='--check-model';p.modelPrepare=spec.args[4]==='--prepare-model';p.voiceInfo=spec.args[4]==='--voice-info';p.voicePrepare=spec.args[4]==='--prepare-voice-model';p.preloadCount=0;p.runCount=0;p.active=false;
      procs.set(id,p);return state(p);
    }
    const p=procs.get(params.processId);check(p,'process exists');
    if(method==='claim'){p.claimed=true;return state(p);}
    if(method==='write'){
      check(p.claimed,'claimed before write');const bytes=Uint8Array.from(atob(params.dataBase64),c=>c.charCodeAt(0));
      if(p.kind==='resident'){
        if(!p.scriptReady){
          const newline=bytes.indexOf(10),length=Number(new TextDecoder().decode(bytes.slice(0,newline)));const script=bytes.slice(newline+1);
          check(script.length===length,'resident script exact UTF-8 byte framing');
          p.input=new TextDecoder().decode(script);check(p.input.includes('worker_source')&&p.input.includes('apply_model')&&p.input.includes('ready.txt'),'resident bundled algorithm+cache');p.scriptReady=true;
        }else{
          const req=JSON.parse(new TextDecoder().decode(bytes));check(req.requestId,'resident correlation ID');
          const emit=event=>{if(!p.finished)p.stdout+=JSON.stringify({...event,requestId:req.requestId})+'\n'};
          if(req.action==='preload'){
            check(!p.active,'preload only while idle');p.preloadCount++;emit({stage:'loading',device:'cpu'});emit({stage:'preloaded',device:'cpu',voiceReady:voiceCached,voiceDevice:'cpu'});
          }else if(req.action==='preloadVoice'){check(voiceCached&&voiceRuntimeInstalled&&!p.active,'secondary model prepared in same resident');emit({stage:'voicePreloaded',voiceReady:true,voiceDevice:'cpu'});
          }else if(req.action==='streamChunk'){
            check(!p.active&&p.preloadCount===1,'stream uses resident model');check(!('source' in req)&&windows.has(req.pcmPath),'only host PCM file reaches resident, never music path or URL');p.active=true;streamRequests.push(req);windows.delete(req.pcmPath);
            emit({stage:'separating',device:'cuda'});
            setTimeout(()=>{if(!p.finished){p.active=false;emit({stage:'done',index:req.index,frames:176400,cache:'output/track-mix-v1/'+req.id+'/'+req.index+'.pcm'});}},300);
          }else if(req.action==='streamClose'){check(!p.active,'close only after bounded chunk');streamRequests.push(req);emit({stage:'cleaned'});
          }else if(req.action==='discardPcm'){windows.delete(req.pcmPath);emit({stage:'cleaned'});
          }else if(req.action==='run'){
            check(!p.active&&p.preloadCount===1,'same resident preloaded once');p.runCount++;p.active=true;
            emit({stage:'decoding',device:'cpu'});emit({stage:'separating',progress:25,device:'cpu'});
            const result={vocalsPath:output+'\\vocals.wav',accompanimentPath:output+'\\accompaniment.wav'};
            if(!longJobs)setTimeout(()=>{if(!p.finished){if(req.mix)mixPrepared=true;p.active=false;emit({stage:'done',progress:100,...result});}},900);
          }else throw Error('Unexpected resident job '+req.action);
        }
      }else p.input+=new TextDecoder().decode(bytes);
      return{bytesWritten:bytes.length};
    }
    if(method==='closeStdin'){
      check(p.input.length>10,'packaged Python delivered through stdin');
      if(p.voiceInfo){p.kind='voice-info';p.expected='MONO_VOICE_INFO='+JSON.stringify({variant:'cpu',runtimeReady:voiceRuntimeInstalled})+'\n';finish(p)}
      else if(p.voicePrepare){p.kind='voice-model';check(p.input.includes('VOICE_SHA256'),'verified secondary model downloader packaged');const emit=(downloaded)=>{p.stdout+='MONO_VOICE_PROGRESS='+JSON.stringify({phase:'download',downloadedBytes:downloaded,totalBytes:4194304})+'\n'};emit(1048576);setTimeout(()=>{if(!p.finished){emit(2097152);}},1500);setTimeout(()=>{if(!p.finished){voiceCached=true;p.expected=p.stdout+'MONO_VOICE_READY={"variant":"cpu"}\n';finish(p)}},3500)}
      else if(cudaMode&&p.input.includes('MONO_STEM_WHEELS=')){
        p.kind='wheel';check(p.input.includes('ThreadPoolExecutor')&&p.input.includes('sha256'),'Python downloader packaged');
        const emit=(downloaded,speed,eta)=>{p.stdout+='MONO_STEM_WHEEL='+JSON.stringify({phase:'download',package:'torch',downloadedBytes:downloaded,totalBytes:4194304,bytesPerSecond:speed,etaSeconds:eta})+'\n'};
        emit(1048576,1048576,3);
        setTimeout(()=>{if(!p.finished)emit(2097152,2097152,1)},3500);
        setTimeout(()=>{if(!p.finished)p.stdout+='MONO_STEM_WHEEL={"phase":"verify","package":"torch","cached":false}\n'},7000);
        setTimeout(()=>{if(!p.finished){p.expected=p.stdout+'MONO_STEM_WHEELS='+JSON.stringify(wheelPaths)+'\n';finish(p)}},9000);
      }
      else if(cudaMode&&p.input.includes('shutil.disk_usage')){p.kind='disk';p.expected=String(64*1024**3)+'\n';finish(p)}
      else if(p.input.includes('platform.machine()')){p.kind='probe';p.expected=JSON.stringify({arch:'AMD64',platform:'win32',implementation:'CPython',bits:64,venv:true,version:[3,12,8]})+'\n';finish(p)}
      else if(p.kind==='check'&&p.modelPrepare){
        check(p.input.includes('MONO_STEM_PROGRESS'),'model progress protocol packaged');
        const emit=(downloaded,total)=>{p.stdout+='MONO_STEM_PROGRESS='+JSON.stringify({phase:'download',downloadedBytes:downloaded,totalBytes:total})+'\n'};
        emit(1048576,4194304);
        setTimeout(()=>{if(!p.finished)emit(2097152,4194304)},4000);
        setTimeout(()=>{if(!p.finished){emit(4194304,4194304);p.stdout+='MONO_STEM_PROGRESS={"phase":"verify"}\n'}},7500);
        setTimeout(()=>{if(!p.finished){modelCached=true;p.expected=p.stdout+'Demucs ready; CUDA: False\n';finish(p)}},10000);
      }
      else if(p.kind==='check'){check(p.input.includes('demucs.pretrained'),'original environment checker');if(p.modelCheck&&!modelCached)p.error=true;p.expected=p.deviceProbe?'MONO_STEM_DEVICE='+JSON.stringify({torchVersion:cudaInstalled?'2.5.1+cu124':'2.5.1+cpu',cudaBuild:cudaInstalled?'12.4':null,cudaReady:cudaInstalled,mpsReady:false,cudaError:cudaInstalled?null:'CPU build'})+'\n':'Demucs ready; CUDA: False\n';finish(p)}
      else if(p.kind==='cache'){p.expected=JSON.stringify({stage:'cache',result:null})+'\n';finish(p)}
      else if(p.kind==='cleanup'){p.expected='{"stage":"cleaned"}\n';finish(p)}
      return null;
    }
    if(method==='getState')return state(p);
    if(method==='readOutput'){check(p.claimed,'claimed before output read');const data=p[params.stream],offset=params.offset;const bytes=new TextEncoder().encode(data);const chunk=bytes.slice(offset,offset+params.maxReadBytes);const nextOffset=offset+chunk.length;return{dataBase64:btoa(String.fromCharCode(...chunk)),nextOffset,eof:p.finished&&nextOffset===bytes.length,lossy:false};}
    if(method==='terminate'){p.terminated=true;p.active=false;p.finished=true;p.expected=p.stdout;return state(p);}
    if(method==='release'){check(p.finished,'no release before tree exit');p.released=true;return null;}
    throw Error('unknown process method '+method);
  }
  if(service==='mono.file-operations-host-service'){
    if(method==='beginSelection'){selectionKind=params.kind;return{selectionId:'select-'+(++selectionId)}}
    if(method==='readSelection'){activeSelection={...file(selectionKind==='folders'?folder:a,selectionKind==='folders'?'directory':'file'),id:'scope-'+selectionId};return{done:true,entries:[activeSelection]}}
    if(method==='releaseEntry'){if(activeSelection?.id===params.id)activeSelection=null;return null}
    if(method==='cancelSelection')return null;
    if(method==='stat'){check(activeSelection,'selection scope retained until scan');return file(params.path,params.path===folder?'directory':'file')}
    if(method==='listDirectory'){check(activeSelection,'selection scope retained while listing');const children=params.path===folder?[file(a),file(folder+'\\note.txt'),file(sub,'directory')]:[file(b)];return{entries:children,total:children.length}}
    if(method==='revealFile')return null;
    throw Error('unexpected file method '+method);
  }
  if(service==='mono.playback-host-service'){
    if(method==='readCurrent')return{source:selectedSource,track:{},position:clockPosition};
    if(method==='readState')return{currentPath:mix.source,position:clockPosition,duration:240,isPlaying:true,speed:1,volume:1};
    if(method==='readCurrentPcm'){
      if(pcmFailures>0){pcmFailures--;throw Object.assign(Error('Current audio unavailable'),{code:'SERVICE_UNAVAILABLE'});}
      check(params.expectedSource===selectedSource,'PCM equality guard references current playback');
      if(params.generation!=null&&params.generation!==generation)return{status:'stale',generation};
      if(selectedSource!==mix.source)return{status:'notLoaded',generation};
      if(selectedSource===onlineSource&&!onlineReady)return{status:'buffering',generation};
      const path=root+'\\pcm-windows\\'+crypto.randomUUID()+'.f32';windows.set(path,selectedSource);
      return{status:'ready',generation,sourceKey:sourceKey(),startFrame:Math.round(params.startSeconds*44100),frames:Math.round(params.durationSeconds*44100),path,sampleRate:44100,channels:2,sampleFormat:'f32le',eof:false};
    }
    throw Error('realtime must never pause, seek or request network source '+method);
  }
  if(service==='mono.audio-effects-host-service'){
    if(method==='getMix')return copy(mix);
    if(method==='loadMix'){check(params.source===mix.source&&params.tracks.map(t=>t.id).join(',')===stemIds.join(',')&&params.format.sampleFormat==='f32le'&&params.format.sampleRate===44100,'provider declares its own seven tracks and float PCM');const [,layout,id,file]=params.cache.split('/');check(layout==='track-mix-v1','generic bounded stream chunks loaded');const index=Number(file.split('.')[0]);if(params.appendOnly&&(mix.provider!=='org.mono.stem-separation'||mix.streamSession!==id))throw Error('Stem stream is no longer active');if(mix.streamSession!==id||mix.provider!=='org.mono.stem-separation'){mix.provider='org.mono.stem-separation';mix.streamSession=id;mix.segments=[];mix.tracks=copy(params.tracks);mix.format=copy(params.format);mix.gains=Object.fromEntries(stemIds.map(id=>[id,1]));mix.bypass=params.bypass===true};mix.segments=mix.segments.filter(s=>s.index!==index);mix.segments.push({index,frames:176400});mix.segments=mix.segments.slice(-12);mix.status='ready';mixPrepared=true;if(loadTimeout){loadTimeout=false;throw new DOMException('Request deadline exceeded','TimeoutError');}return copy(mix)}
    if(method==='setMixGains'){for(const [id,gain] of Object.entries(params.gains)){check(mix.tracks.some(t=>t.id===id),'custom gain ID belongs to provider');mix.gains[id]=gain};if(typeof params.bypass==='boolean')mix.bypass=params.bypass;else if(Object.keys(params.gains).length)mix.bypass=false;return copy(mix)}
    if(method==='clearMix'){if(params.streamSession&&(mix.provider!=='org.mono.stem-separation'||mix.streamSession!==params.streamSession))return {...copy(mix),cleared:false};mix.status='original';mix.provider=null;mix.streamSession=null;mix.segments=[];mix.tracks=[];mix.format=null;mix.gains={};mix.bypass=true;return {...copy(mix),cleared:true}}
  }
  throw Error('Unexpected RPC '+service+'.'+method);
}};
const options={pythonPath:'',device:cudaMode?'cuda':'cpu'},cleanups=[];
const context={get(name){
  if(name==='mono.remote-client')return gateway;
  if(name==='mono.connection')return{async request(method){check(method==='config.get','read existing own plugin configuration');return{value:options}}};
  if(name==='mono.slots')return{whenDeclared(slot,register){register({register(entry){if(slot==='main.page')page=entry.component;if(slot==='player.actions'){check(entry.kind==='list'&&entry.id==='org.mono.stem-separation.player-mixer','existing native player action slot');playerAction=entry;}return()=>{}}});return()=>{}}};
  if(name==='mono.navigation')return{open(){}};
  if(name==='mono.layout')return{getSnapshot(){return{}},subscribe(){return()=>{}}};
  throw Error('unexpected dependency '+name);
},effect(fn){const release=fn();if(typeof release==='function'){cleanups.push(release);return release}return()=>{}}};
instantiate({versions:VERSIONS,vue:Vue,'@deepseek-ai/cordis':{}}).apply(context);
check(page&&playerAction,'Client batch page and player action registered');
let app;const slotProps={track:{id:'fixture',title:'Fixture'},isPlaying:true,locale:'zh-CN',scene:'lyrics'};const fallthroughWarnings=[];const playerApp=Vue.createApp({render:()=>Vue.h(playerAction.component,playerAction.inheritSlotProps===false?{}:slotProps)});playerApp.config.warnHandler=(message)=>{if(message.includes('Extraneous non-props attributes'))fallthroughWarnings.push(message)};playerApp.mount('#player');
const shadow=()=>document.querySelector('#app > div')?.shadowRoot;
const panel=()=>document.querySelector('[data-stem-mixer-panel]:popover-open');
const trigger=()=>document.querySelector('#player button[aria-label="实时多轨调音台"]');
const mixerSwitch=()=>panel()?.querySelector('[role="switch"]');
const faders=()=>[...(panel()?.querySelectorAll('.stem-mixer-band input')||[])];
const isOn=()=>mixerSwitch()?.getAttribute('aria-checked')==='true';
const button=text=>[...(shadow()?.querySelectorAll('button')||[]),...(panel()?.querySelectorAll('button')||[])].find(e=>e.textContent.trim()===text);
(async()=>{
  const resident=()=>[...procs.values()].filter(p=>p.kind==='resident');
  check(!trigger(),'no playback-bar icon until model readiness is confirmed');
  if(cudaMode){
    step='cuda-prepare';app=Vue.createApp(page);app.mount('#app');
    await until(()=>button('一键准备'),'GPU install requires explicit preparation');button('一键准备').click();
    const progress=()=>shadow()?.querySelector('.environment-progress progress');
    await until(()=>progress()?.value===25&&shadow()?.textContent.includes('1.0 MiB/s'),'download byte progress and real speed');
    check(shadow().textContent.includes('剩余约 3 秒'),'estimated remaining time');
    button('取消准备').click();await until(()=>button('一键准备'),'cancel preparation');
    check([...procs.values()].some(p=>p.kind==='wheel'&&p.released&&p.terminated),'download cancellation releases native tree');
    button('一键准备').click();await until(()=>progress()?.value===25,'retry preparation');
    await until(()=>progress()?.value===50&&shadow()?.textContent.includes('2.0 MiB/s'),'live speed update');
    check(shadow().textContent.includes('剩余约 1 秒'),'updated ETA');
    await until(()=>shadow()?.textContent.includes('正在校验 PyTorch 安装包')&&!progress()?.hasAttribute('value'),'hash verification stage');
    check(!shadow().textContent.includes('MiB/s'),'stale speed removed during verification');
    await until(()=>shadow()?.textContent.includes('已准备好，可以开始分离'),'verified wheel installed and model loaded');
    check(cudaInstalled&&[...procs.values()].filter(p=>p.kind==='pip').length===1,'only install after successful verified download');
  }else if(prepareMode){
    step='prepare';app=Vue.createApp(page);app.mount('#app');
    await until(()=>button('一键准备'),'missing model requires explicit preparation');
    check(!trigger(),'missing base model keeps playback-bar action hidden');
    button('一键准备').click();
    const progress=()=>shadow()?.querySelector('.environment-progress progress');
    await until(()=>progress()?.value===25&&progress()?.hasAttribute('value'),'actual download 25%');
    check(!trigger(),'downloading base model keeps playback-bar action hidden');
    check(shadow().textContent.includes('1.0 MiB / 4.0 MiB')&&shadow().textContent.includes('25%'),'actual byte counts and percentage');
    await until(()=>progress()?.value===50,'existing progress bar changes as bytes arrive');
    check(shadow().textContent.includes('2.0 MiB / 4.0 MiB')&&shadow().textContent.includes('50%'),'byte counts reactively update');
    app.unmount();app=Vue.createApp(page);app.mount('#app');
    await until(()=>shadow()?.textContent.includes('50%'),'reopening shows current download, without restart');
    await until(()=>shadow()?.textContent.includes('正在校验并载入分离模型')&&!progress()?.hasAttribute('value'),'verification is indeterminate, not fake percent');
    await until(()=>shadow()?.textContent.includes('已准备好，可以开始分离'),'ready only after resident model loads');
    check(!progress(),'ready removes preparation progress');check([...procs.values()].filter(p=>p.modelPrepare).length===1,'one model download');
  }else{
    await until(()=>resident().length===1&&resident()[0].preloadCount===1,'preload on plugin activation before opening page');
    app=Vue.createApp(page);app.mount('#app');
  }
  await until(()=>shadow()?.textContent.includes('已准备好，可以开始分离'),'environment ready');
  step='select';button('选择文件夹').click();await until(()=>button('分离整个文件夹')&&!button('分离整个文件夹').disabled,'selected folder');
  step='start';button('分离整个文件夹').click();await until(()=>resident().some(p=>p.active),'Python separation');
  check(calls.some(x=>x.method==='stat')&&calls.filter(x=>x.method==='listDirectory').length===2,'existing file service scans selected directory and nested folder');
  step='reopen';app.unmount();await pause(400);check(!resident().some(p=>p.terminated),'closing panel does not stop job');app=Vue.createApp(page);app.mount('#app');
  await until(()=>shadow()?.textContent.includes('已处理 2 / 2 首'),'batch completed after reopening');
  check(resident().length===1&&resident()[0].runCount===2&&resident()[0].preloadCount===1,'both files reuse one preloaded worker');
  button('查看人声').click();await until(()=>calls.some(x=>x.method==='revealFile'),'output reveal');
  step='mix';check(!shadow().querySelector('.mix-card')&&!shadow().textContent.includes('开启实时七轨'),'old batch-page mixer removed');
  if(voicePrepareMode){
    await until(()=>button('准备主唱/和声模型'),'secondary preparation remains accessible in plugin page');
    check(!trigger()&&!panel(),'missing secondary model keeps playback-bar icon and popover hidden');
    button('准备主唱/和声模型').click();await until(()=>shadow()?.querySelector('.stem-model-progress progress')?.value===25,'voice model download progress in plugin page');
    check(!trigger(),'downloading secondary model keeps playback-bar icon hidden');
    await until(()=>trigger()&&voiceCached&&voiceRuntimeInstalled,'secondary model prepared and preloaded; icon automatically appears');
    check(resident().length===1&&resident()[0].preloadCount===1,'preparing voice model reuses current resident');
    check(!shadow()?.querySelector('.stem-model-card'),'completed model preparation card disappears');
  }
  await until(()=>trigger()&&trigger().getAttribute('aria-haspopup')==='dialog','native playback bar icon only after models ready');
  trigger().click();await until(()=>panel()&&mixerSwitch(),'player popover opened');
  await until(()=>!mixerSwitch().disabled,'both models ready');
  check(!panel().textContent.includes('独立调节各轨道音量')&&panel().querySelector('.stem-mixer-status').closest('footer'),'status moved to bottom beside presets; extra subtitle removed');
  check(!isOn()&&faders().length===7&&faders().every(f=>f.disabled),'seven visible disabled sliders before enabling');
  mixerSwitch().click();await until(()=>panel()?.textContent.includes('正在实时分离缓冲'),'buffering shows original audio');
  await until(()=>faders().length===7&&faders().every(f=>!f.disabled),'first segment immediately enables faders');
  await until(()=>panel()?.querySelector('.stem-mixer-status')?.textContent.startsWith('已缓冲 '),'ready bypass status only displays buffered duration');
  check(panel().querySelector('.stem-mixer-status').textContent.includes('分离速度'),'retain processing speed after removing original-playback label');
  check(streamRequests.some(r=>r.action==='streamChunk'&&r.index===0),'first chunk at source time');
  check(panel().textContent.includes('吉他')&&panel().textContent.includes('钢琴')&&panel().textContent.includes('主唱')&&panel().textContent.includes('和声'),'seven independent sliders');
  const rects=faders().map(f=>f.getBoundingClientRect());check(rects.every((rect,i)=>getComputedStyle(faders()[i]).writingMode==='vertical-lr'&&rect.height>rect.width*3&&Math.abs(rect.y-rects[0].y)<1&&(i===0||rect.x>rects[i-1].x)),'seven vertical sliders aligned in one row');
  check(getComputedStyle(panel().querySelector('.stem-mixer-band output')).fontSize==='10px'&&getComputedStyle(panel().querySelector('.stem-mixer-track-label')).fontSize==='10px'&&getComputedStyle(button('伴奏')).fontSize==='11px','compact typography equals Mono equalizer');
  const panelRect=panel().getBoundingClientRect(),anchor=trigger().getBoundingClientRect();check(panelRect.bottom<anchor.top&&panelRect.left>=0&&panelRect.right<=innerWidth,'popover is anchored above playback bar and within viewport');
  document.documentElement.dataset.theme='pink';await pause(50);check(getComputedStyle(panel()).backgroundColor==='rgb(255, 252, 253)'&&getComputedStyle(mixerSwitch()).backgroundColor==='rgb(185, 77, 120)','popover and switch follow Mono pink theme');
  document.documentElement.dataset.theme='blueWhite';
  button('伴奏').click();await until(()=>stemGains()==='1,1,1,1,1,0,1'&&!mix.bypass,'accompaniment keeps backing and mutes lead');
  if(window.__previewMode){document.body.dataset.result='PASS';return;}
  button('纯人声').click();await until(()=>stemGains()==='0,0,0,0,0,1,1'&&!mix.bypass,'gains applied');
  let session=mix.streamSession;
  await until(()=>mix.segments.length>=3,'several chunks buffered ahead');
  check(stemGains()==='0,0,0,0,0,1,1'&&!mix.bypass,'appending segments must preserve live gains');
  check(mixPrepared&&resident().length===1&&resident()[0].runCount===2,'stream does not launch a whole track separation');
  step='seek';clockPosition=80;await until(()=>streamRequests.some(r=>r.action==='streamChunk'&&r.index===20),'seek trajectory prioritizes current segment');
  await until(()=>mix.segments.some(s=>s.index===20),'new position segment arrives');
  check(mix.streamSession===session&&stemGains()==='0,0,0,0,0,1,1'&&!mix.bypass,'same session and gains on seek');
  step='playback-timeout';const beforeOutage=session,preloadBefore=resident()[0].preloadCount;
  playbackBlocked=true;await until(()=>deadlineCount>=2&&panel()?.textContent.includes('等待播放恢复 · 将自动重试'),'transient host timeout shows auto retry');
  await pause(1500);check(isOn()&&!mixerSwitch().disabled,'seven tracks remain enabled during outage');
  check(!streamRequests.some(r=>r.action==='streamClose'&&r.id===beforeOutage)&&resident().length===1&&resident()[0].preloadCount===preloadBefore,'timeout does not retire the stream or reload model');
  // Same selected song, but the player lost its decoder and current mix.
  mix.source=null;mix.provider=null;mix.streamSession=null;mix.segments=[];mix.status='original';mix.tracks=[];mix.gains={};mix.bypass=true;generation++;playbackBlocked=false;
  await until(()=>panel()?.textContent.includes('等待当前歌曲加载'),'unloaded current song waits without disabling');
  check(isOn()&&!mixerSwitch().disabled,'unloaded state preserves enabled intent');
  // Also exercise a successful native load whose acknowledgement timed out.
  pcmFailures=2;loadTimeout=true;mix.source=a;
  await until(()=>pcmFailures===0&&!loadTimeout&&mix.streamSession&&mix.streamSession!==beforeOutage&&stemGains()==='0,0,0,0,0,1,1'&&!mix.bypass,'recover same song with desired mix after PCM and load RPC errors');
  session=mix.streamSession;check(resident().length===1&&resident()[0].preloadCount===preloadBefore,'same resident survives recovery');
  check(streamRequests.some(r=>r.action==='streamClose'&&r.id===beforeOutage),'obsolete detached session cleaned safely');
  await until(()=>faders().length===7&&faders().every(f=>!f.disabled),'recovered seven-track controls');
  step='track-change';mix.source=b;selectedSource=b;generation++;clockPosition=8;mix.provider=null;mix.streamSession=null;mix.segments=[];mix.status='original';mix.tracks=[];mix.gains={};mix.bypass=true;
  await until(()=>streamRequests.some(r=>r.action==='streamChunk'&&r.sourceKey==='b'.repeat(64)&&r.index===2),'new track prioritized');
  await until(()=>mix.streamSession&&mix.streamSession!==session&&stemGains()==='0,0,0,0,0,1,1'&&!mix.bypass,'track switch retains desired mix');
  const localSession=mix.streamSession;check(streamRequests.some(r=>r.action==='streamClose'&&r.id===session),'old stream cache retired');
  step='online-cache';selectedSource=onlineSource;generation++;onlineReady=false;clockPosition=16;mix.source=null;mix.status='original';mix.provider=null;mix.streamSession=null;mix.segments=[];mix.tracks=[];mix.gains={};mix.bypass=true;
  await until(()=>panel()?.textContent.includes('等待当前歌曲')||panel()?.textContent.includes('正在实时分离缓冲'),'selected/unloaded source waits');
  mix.source=onlineSource;await until(()=>calls.some(c=>c.method==='readCurrentPcm'&&c.params.expectedSource===onlineSource),'online source asks host only for PCM');
  await pause(750);check(!streamRequests.some(r=>r.action==='streamChunk'&&r.sourceKey==='c'.repeat(64)),'no inference while online cache lacks real PCM');
  onlineReady=true;await until(()=>streamRequests.some(r=>r.action==='streamChunk'&&r.sourceKey==='c'.repeat(64)&&r.index===4),'existing ready online PCM processed');
  await until(()=>mix.streamSession&&mix.streamSession!==localSession&&stemGains()==='0,0,0,0,0,1,1'&&!mix.bypass,'online track mixes on same source and preserves gains');
  const newSession=mix.streamSession;check(streamRequests.some(r=>r.action==='streamClose'&&r.id===localSession),'local session retired on online switch');
  step='realtime-reopen';trigger().click();await until(()=>!panel(),'closing popover');app.unmount();clockPosition=120;await until(()=>mix.segments.some(s=>s.index===30),'stream continues with batch page and popover closed');
  check(trigger().classList.contains('active'),'player icon remains active while panel closed');
  trigger().click();await until(()=>panel()&&isOn()&&faders().every(f=>!f.disabled),'reopened popover preserves active stream');
  check(Number(faders()[5].value)===1&&Number(faders()[6].value)===1&&Number(faders()[0].value)===0,'reopened popover retains gain settings');
  app=Vue.createApp(page);app.mount('#app');
  step='stop-during-timeout';playbackBlocked=true;await until(()=>panel()?.textContent.includes('等待播放恢复 · 将自动重试'),'waiting before manual stop');
  mixerSwitch().click();await until(()=>mix.status==='original'&&streamRequests.some(r=>r.action==='streamClose'&&r.id===newSession),'manual stop during outage clears owned mix');
  playbackBlocked=false;await until(()=>panel()&&!isOn()&&!mixerSwitch().disabled,'stream stopped');
  await pause(1500);check(mix.provider===null&&!isOn(),'manual stop does not restart after recovery');
  check(resident().length===1&&!resident()[0].terminated,'normal streaming stop keeps model loaded');
  step='provider-takeover';mixerSwitch().click();await until(()=>mix.provider==='org.mono.stem-separation'&&mix.streamSession,'stem starts a new provider stream');
  const retiredSession=mix.streamSession;mix.provider='org.example.thirdparty';mix.streamSession='abcdefab-1111-2222-3333-444444444444';mix.status='ready';mix.segments=[{index:30,frames:192000}];mix.tracks=[{id:'voice.custom',name:'自定义人声'},{id:'band.custom',name:'自定义伴奏'}];mix.format={sampleRate:48000,channels:1,sampleFormat:'f32le'};mix.gains={'voice.custom':1,'band.custom':.2};mix.bypass=false;
  await until(()=>streamRequests.some(r=>r.action==='streamClose'&&r.id===retiredSession),'old realtime provider stops after takeover');
  await pause(1000);check(mix.provider==='org.example.thirdparty'&&mix.gains['band.custom']===.2,'stale provider did not clear or replace other provider');
  await until(()=>faders().length===2&&panel()?.textContent.includes('自定义人声'),'custom provider tracks and labels rendered');
  check(!button('纯人声')&&!button('伴奏'),'no Demucs-specific preset for custom tracks');
  const slider=faders()[0];slider.value='0.75';slider.dispatchEvent(new Event('input',{bubbles:true}));
  await until(()=>mix.gains['voice.custom']===.75&&!mix.bypass,'arbitrary track ID gain applied');
  button('原曲').click();await until(()=>mix.bypass&&mix.gains['voice.custom']===1,'explicit original bypass independent of unit gains');
  await until(()=>isOn()&&!mixerSwitch().disabled,'public mixer control on another provider');mixerSwitch().click();
  await until(()=>mix.provider===null,'explicit user clear of current shared mix');trigger().click();await until(()=>!panel(),'close popover before batch');
  step='cancel';longJobs=true;button('选择音乐').click();await until(()=>button('开始分离')&&!button('开始分离').disabled,'new selection');button('开始分离').click();
  await until(()=>resident().some(p=>p.active),'new task running');button('取消任务').click();
  await until(()=>shadow().textContent.includes('已取消，已完成的结果保留'),'cancelled');
  check(resident().some(p=>p.terminated&&p.released),'cancel terminates tree then releases');
  check([...procs.values()].some(p=>p.kind==='cleanup'&&p.released),'cleanup runs only for incomplete output');
  check(!calls.some(x=>x.service==='org.mono.stem-separation.control'),'no private backend service');
  step='retry';longJobs=false;await until(()=>button('开始分离')&&!button('开始分离').disabled,'ready after cancel');button('开始分离').click();
  await until(()=>shadow().textContent.includes('已处理 1 / 1 首')&&resident().length===2&&resident()[1].preloadCount===1,'fresh resident after explicit cancellation');
  check(!resident()[1].finished,'new model stays resident after completion');
  app.unmount();await pause(300);check(!resident()[1].terminated,'idle resident survives closing page');
  check(!fallthroughWarnings.length,'lyrics scene slot attributes must not leak into fragment/Teleport roots: '+fallthroughWarnings.join('; '));check(playerAction.inheritSlotProps===false,'player action must opt out of unused slot props');playerApp.unmount();await Promise.allSettled(cleanups.map(fn=>fn()));check(resident()[1].terminated&&resident()[1].released,'plugin activation shutdown releases model process');document.body.dataset.result='PASS';
})().catch(error=>{document.body.dataset.result='FAIL:'+step+':'+error.message;document.body.dataset.trace=JSON.stringify(calls.map(x=>x.method));});
`;
const theme=await readFile('src/mono-web/src/plugins/theme-ui/styles/theme-tokens.css','utf8')+'\n'+await readFile('src/mono-web/src/plugins/theme-ui/styles/typography.css','utf8')+'\n'+await readFile('src/mono-web/src/plugins/theme-ui/pink.css','utf8');
const preview=process.env.MONO_TEST_STEM_PANEL_PREVIEW==='1';
await writeFile(path.join(stage,'vue.js'),vue);
await writeFile(path.join(stage,'fixture.js'),factory+'\n'+test.replace('VERSIONS',JSON.stringify(build.sharedDependencies)));
const target=path.join(stage,'fixture.html');await writeFile(target,'<!DOCTYPE html><html data-theme="blueWhite"><head><meta charset="utf-8"><style>'+theme+'\n'+entries.get('ui.css').toString()+'\nhtml,body,#app{height:100%;margin:0}body{background:var(--smw-bg-workspace);color:var(--smw-text-body);font-family:var(--smw-font-sans,system-ui)}#player{position:fixed;z-index:20;bottom:12px;right:32px;display:flex;align-items:center;height:40px}#player .icon-button{display:grid;place-items:center;box-sizing:border-box;width:34px;height:34px;padding:0;border:0;background:var(--smw-bg-panel);color:var(--smw-text-body);border-radius:6px}</style></head><body><div id="app"></div><div id="player"></div><script>window.__prepareMode='+JSON.stringify(process.env.MONO_TEST_STEM_PREPARE==='1')+';window.__cudaMode='+JSON.stringify(process.env.MONO_TEST_STEM_CUDA==='1')+';window.__voicePrepareMode='+JSON.stringify(process.env.MONO_TEST_STEM_VOICE==='1')+';window.__previewMode='+JSON.stringify(preview)+';window.onerror=(m)=>{document.body.dataset.result="ERROR:"+m};</script><script src="vue.js"></script><script src="fixture.js"></script></body></html>');
const chrome=process.env.MONO_TEST_CHROME||'C:/Program Files/Google/Chrome/Application/chrome.exe';
const run=spawnSync(chrome,['--headless=new','--enable-logging=stderr','--disable-gpu','--disable-background-networking','--disable-extensions','--no-first-run','--no-default-browser-check','--user-data-dir='+path.join(stage,'chrome'),'--window-size=1100,900','--virtual-time-budget=90000','--dump-dom',...(preview?['--screenshot='+path.join(stage,'panel.png')]:[]),pathToFileURL(target).href],{windowsHide:true,encoding:'utf8',timeout:50000,maxBuffer:8*1024*1024});
if(run.error)throw run.error;assert.equal(run.status,0,run.stderr);const result=/data-result="([^"]+)"/.exec(run.stdout)?.[1];assert.equal(result,'PASS',(result||run.stderr.slice(-1500))+' '+(/data-trace="([^"]+)"/.exec(run.stdout)?.[1]||''));
if(preview)console.log('PANEL_SCREENSHOT '+path.join(stage,'panel.png'));
console.log(process.env.MONO_TEST_STEM_CUDA==='1'?'STEM_CUDA_WHEEL_PROGRESS_SPEED_ETA_CANCEL_RETRY_LOCAL_INSTALL_PASS':process.env.MONO_TEST_STEM_PREPARE==='1'?'STEM_MODEL_PROGRESS_UI_BYTES_REOPEN_VERIFY_READY_PASS':'STEM_7_TRACK_LEAD_BACKING_NATIVE_POPOVER_THEME_TIMEOUT_RECOVERY_RESIDENT_REUSE_PASS');
