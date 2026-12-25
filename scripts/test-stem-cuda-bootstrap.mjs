import assert from 'node:assert/strict';
import { build } from 'esbuild';

// Compile the real environment controller with inert bundled Python sources.
// Installation requests are captured, not executed or downloaded.
const compiled=await build({entryPoints:['plugins/stem-separation/source/ui/bootstrap.mjs'],bundle:true,format:'esm',platform:'node',write:false,plugins:[{name:'fixture-assets',setup(build){
  build.onResolve({filter:/python-assets\.mjs$/},()=>({path:'fixture',namespace:'fixture'}));
  build.onLoad({filter:/.*/,namespace:'fixture'},()=>({contents:'export const checkEnvironment="CHECK_ENV";export const downloadWheels="DOWNLOAD_WHEELS";export const requirements="demucs==4.0.1\\ntorch==2.5.1\\ntorchaudio==2.5.1\\nnumpy==1.26.4";'}));
}}]});
const { createEnvironment }=await import('data:text/javascript;base64,'+Buffer.from(compiled.outputFiles[0].contents).toString('base64'));
const dRoot='D:\\Mono\\data\\plugin-data\\org.mono.stem-separation';
const cRoot='C:\\Users\\Fixture\\AppData\\Roaming\\Mono\\plugin-data\\org.mono.stem-separation';
const sys='C:\\Python312\\python.exe';
function makeFixture({root=dRoot,free=80*1024**3,driver='610.88',gpuInitially=false,broken=false,modelInitially=true,systemVersion=[3,12,8],localUvPython=false}={}){
  const env=root+'\\environment',python=env+'\\venv\\Scripts\\python.exe',uv=env+'\\tools\\uv.exe',managed=env+'\\python\\python.exe';
  let exists=root===cRoot||gpuInitially,uvExists=root===cRoot||gpuInitially,gpuInstalled=gpuInitially,modelCached=modelInitially,managedExists=localUvPython,preloaded=[];
  const calls=[];const settings={device:'cuda',pythonPath:''};
  const runner={
    async resolve(command){
      if(command==='python.exe'||command===sys)return sys;
      if(command===uv&&uvExists||command==='nvidia-smi.exe')return command;
      if(command===python&&exists||command===managed&&managedExists)return command;
      throw Error('unavailable '+command);
    },
    async python(executable,script,args,options){
      calls.push({kind:'python',exe:executable,script,args,env:options?.env});
      if(script.includes('platform.machine()')){assert.equal(args[0],root);return{stdout:JSON.stringify({platform:'win32',arch:'AMD64',implementation:'CPython',bits:64,venv:true,version:executable===sys?systemVersion:[3,12,8]})};}
      if(script.includes('urllib.request.urlopen')){assert.equal(args[2],uv);uvExists=true;return{stdout:''};}
      if(script.includes('shutil.disk_usage'))return{stdout:String(free)};
      if(script==='DOWNLOAD_WHEELS'){
        assert.ok(['cu118','cu121','cu124'].includes(args[0]));assert.equal(executable,python);
        const report=event=>options.onLine('MONO_STEM_WHEEL='+JSON.stringify(event));
        report({phase:'download',package:'torch',downloadedBytes:1048576,totalBytes:4194304,bytesPerSecond:1048576,etaSeconds:3});
        assert.equal(environment.status.progress,25);assert.equal(environment.status.bytesPerSecond,1048576);assert.equal(environment.status.etaSeconds,3);
        report({phase:'verify',package:'torch',cached:false});assert.equal(environment.status.progress,null);assert.equal(environment.status.bytesPerSecond,null);
        return{stdout:'MONO_STEM_WHEELS='+JSON.stringify(['torch','torchaudio'].map(pkg=>env+'\\wheels\\'+pkg+'-2.5.1+'+args[0]+'-cp312-cp312-win_amd64.whl'))};
      }
      assert.equal(script,'CHECK_ENV');assert.equal(executable,python,'only the owned environment is installed/used');
      if(args[0]==='--probe-device')return{stdout:'MONO_STEM_DEVICE='+JSON.stringify({torchVersion:gpuInstalled?'2.5.1+cu124':'2.5.1+cpu',cudaBuild:gpuInstalled?'12.4':null,cudaReady:gpuInstalled&&!broken,mpsReady:false,cudaError:broken?'Driver failed':'CPU build'})};
      if(args[0]==='--check-model'){if(!modelCached)throw Error('model not cached');return{stdout:'cached original six-stem model'};}
      if(args[0]==='--prepare-model'){
        const report=event=>options.onLine('MONO_STEM_PROGRESS='+JSON.stringify(event));
        report({phase:'download',downloadedBytes:1048576,totalBytes:4194304});
        assert.equal(environment.status.progress,25);assert.equal(environment.status.downloadedBytes,1048576);
        report({phase:'download',downloadedBytes:2097152,totalBytes:null});
        assert.equal(environment.status.progress,null);assert.equal(environment.status.downloadedBytes,2097152);
        report({phase:'download',downloadedBytes:4194304,totalBytes:4194304});assert.equal(environment.status.progress,100);
        report({phase:'verify'});assert.equal(environment.status.progress,null);assert.match(environment.status.message,/校验/);
        modelCached=true;return{stdout:'prepared model'};
      }
      throw Error('Unexpected Python arguments '+args);
    },
    async run(exe,args,options){
      calls.push({kind:'run',exe,args,env:options?.env});
      if(exe==='nvidia-smi.exe')return{stdout:driver+'\n'};
      if(exe===uv&&args[0]==='python'&&args[1]==='install'){assert.equal(options.env.UV_PYTHON_INSTALL_DIR,env+'\\python');managedExists=true;return{stdout:''};}
      if(exe===uv&&args[0]==='python'&&args[1]==='find'){assert.ok(args.includes('--no-python-downloads'));if(!managedExists)throw Error('no installed compatible Python');return{stdout:managed+'\n'};}
      if((exe===managed||exe===sys)&&args.includes('venv')){assert.equal(args.at(-1),env+'\\venv');assert.ok(args.includes('--without-pip'));exists=true;return{stdout:''};}
      if(exe===uv&&args[0]==='pip'){
        assert.equal(args[args.indexOf('--python')+1],python);
        assert.ok(args.includes('--no-cache'));
        assert.ok(args.includes('demucs==4.0.1'));
        assert.ok(args.some(arg=>arg.startsWith(env+'\\wheels\\torch-2.5.1+cu')&&arg.endsWith('.whl')));assert.ok(!args.some(arg=>arg.startsWith('torch==')));
        gpuInstalled=true;return{stdout:''};
      }
      throw Error('unexpected child '+exe+' '+args.join(' '));
    }
  };
  const environment=createEnvironment(runner,async()=>settings,{platform:'Win32',dataDirectory:async()=>root,onReady:async input=>{preloaded.push(input);return{device:input.device}},onInvalidate:async()=>calls.push({kind:'retire'})});
  const check=async (install=false)=>{environment.begin(install);await environment.pending;return environment.status;};
  return {environment,settings,calls,preloaded,check,env,python,root};
}
const d=makeFixture({modelInitially:false});
assert.equal((await d.check()).stage,'missing');
assert.ok(!d.calls.some(c=>c.kind==='run'&&c.args[0]==='pip'||c.kind==='python'&&c.args[0]==='--prepare-model'),'selecting GPU does not download');
assert.equal((await d.check(true)).stage,'ready');
assert.ok(d.calls.some(c=>c.kind==='run'&&c.exe===sys&&c.args.includes('venv')),'existing system Python creates owned venv');
assert.ok(!d.calls.some(c=>c.kind==='run'&&c.args[0]==='python'&&c.args[1]==='install'),'no repeated Python download');
const install=d.calls.find(c=>c.kind==='run'&&c.args[0]==='pip');
assert.ok(install.args.includes(d.env+'\\wheels\\torch-2.5.1+cu124-cp312-cp312-win_amd64.whl')&&install.args.includes(d.env+'\\wheels\\torchaudio-2.5.1+cu124-cp312-cp312-win_amd64.whl'));assert.ok(d.calls.some(c=>c.kind==='python'&&c.script==='DOWNLOAD_WHEELS'&&c.args[0]==='cu124'));
assert.ok(install.args.includes('https://download.pytorch.org/whl/cu124'));
assert.equal(install.env.TORCH_HOME,d.env+'\\models');
assert.equal(install.env.TEMP,d.env+'\\tmp');assert.equal(install.env.MONO_PLUGIN_DATA_DIR,d.root);
assert.equal(d.preloaded.at(-1).device,'cuda');
assert.equal(d.environment.status.stage,'ready');assert.equal(d.environment.status.progress,undefined);
assert.equal(d.preloaded.at(-1).python,d.python);
d.settings.device='cpu';await d.environment.getStatus();assert.equal((await d.check()).stage,'ready');assert.equal(d.preloaded.at(-1).python,d.python);
assert.equal(d.calls.filter(c=>c.kind==='run'&&c.args[0]==='pip').length,1,'CUDA build also supports CPU without reinstalling');
const low=makeFixture({root:cRoot,free:6.5*1024**3});
assert.equal((await low.check(true)).stage,'error');
assert.match(low.environment.status.message,/空间不足/);assert.ok(!low.calls.some(c=>c.kind==='run'&&c.args[0]==='pip'));
const old=makeFixture({driver:'531.50'});assert.equal((await old.check(true)).stage,'ready');assert.ok(old.calls.find(c=>c.kind==='run'&&c.args[0]==='pip').args.some(a=>a.endsWith('torch-2.5.1+cu121-cp312-cp312-win_amd64.whl')));
const broken=makeFixture({gpuInitially:true,broken:true});assert.equal((await broken.check(true)).stage,'error');assert.match(broken.environment.status.message,/初始化失败/);assert.ok(!broken.calls.some(c=>c.kind==='run'&&c.args[0]==='pip'));
const local=makeFixture({systemVersion:[3,13,0],localUvPython:true});
assert.equal((await local.check(true)).stage,'ready');
assert.ok(local.calls.some(c=>c.kind==='run'&&c.args.includes('venv')&&c.exe!==sys),'reuse existing uv-managed Python if system version is incompatible');
assert.ok(!local.calls.some(c=>c.kind==='run'&&c.args[0]==='python'&&c.args[1]==='install'),'local managed Python also skips download');
const fallback=makeFixture({systemVersion:[3,13,0]});
assert.equal((await fallback.check(true)).stage,'ready');
assert.ok(fallback.calls.some(c=>c.kind==='run'&&c.args[0]==='python'&&c.args[1]==='install'),'only incompatible/missing interpreters require download');
assert.ok(!fallback.calls.some(c=>c.kind==='run'&&c.exe===sys&&c.args.includes('venv')),'unsupported interpreter never creates environment');
console.log('LOCAL_PYTHON_VENV_FIRST_UV_DISCOVERY_FALLBACK_CUDA_PIN_DISK_GUARD_PASS');
