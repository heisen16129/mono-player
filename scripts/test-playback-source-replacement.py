"""Actual native Host regression: synthetic WAV over controlled localhost HTTP.
No network music, normal Mono store, or running desktop is accessed.
"""
from pathlib import Path
from http.server import ThreadingHTTPServer,BaseHTTPRequestHandler
import tempfile,subprocess,os,threading,time,struct,json,uuid,hashlib,csv,wave,shutil,concurrent.futures

repo=Path(__file__).resolve().parent.parent;tmp=(repo/'.tmp').resolve();tmp.mkdir(exist_ok=True)
fixture=Path(tempfile.mkdtemp(prefix='mono-source-replacement-',dir=tmp)).resolve();assert fixture.parent==tmp
for name,ex in [('mono-cli.exe','src/mono-cli/target/release/mono-cli.exe'),('mono-host.exe','src/mono-host/target/release/mono-host.exe'),('mono-player.exe','src/mono-desktop/target/release/mono-player.exe')]:shutil.copy2(repo/ex,fixture/name)
for name in ('database','cache','webview'):(fixture/'data'/name).mkdir(parents=True)
(fixture/'data'/'.mono-player-v1').touch();env=os.environ.copy();env.update(MONO_WEB_ENABLED='0',MONO_WEB_OPEN='0');flags=subprocess.CREATE_NO_WINDOW
music=fixture/'fixture-local.wav'
with wave.open(str(music),'wb') as f:f.setnchannels(1);f.setsampwidth(2);f.setframerate(8000);f.writeframes(bytes(2*8000*40))
content=music.read_bytes();modes={name:(threading.Event(),threading.Event()) for name in ('headers','body','midstream','online-to-online','stop','provider','revision')}
class Controlled(BaseHTTPRequestHandler):
 def do_GET(self):
  mode=self.path.split('?')[0].rsplit('/',1)[-1].split('.')[0]
  events=modes.get(mode)
  try:
   if mode=='headers':events[0].set();events[1].wait(12)
   self.send_response(200);self.send_header('Content-Type','audio/wav');self.send_header('Content-Length',str(len(content)));self.end_headers();self.wfile.flush()
   if mode=='midstream':
    split=44+2*8000*2;self.wfile.write(content[:split]);self.wfile.flush();events[0].set();events[1].wait(12);self.wfile.write(content[split:])
   elif events and mode!='headers':events[0].set();events[1].wait(12);self.wfile.write(content)
   else:self.wfile.write(content)
  except OSError:pass
 def log_message(self,*args):pass
server=ThreadingHTTPServer(('127.0.0.1',0),Controlled);server.daemon_threads=True;threading.Thread(target=server.serve_forever,daemon=True).start()
origin=f'http://127.0.0.1:{server.server_port}';cli=fixture/'mono-cli.exe'
def call(*args):
 p=subprocess.run([str(cli),'--json',*args],cwd=fixture,env=env,capture_output=True,timeout=40,creationflags=flags);assert p.returncode==0,(args,p.stderr);return json.loads(p.stdout)
sid=next(csv.reader(subprocess.check_output(['whoami.exe','/user','/fo','csv','/nh'],creationflags=flags).decode().strip().splitlines()))[1]
address=r'\\.\pipe\mono-cli-v1-'+sid+'-'+hashlib.sha256(str(fixture/'data').lower().encode()).hexdigest()
def remote(method,params={},service='mono.playback-host-service'):
 rid=str(uuid.uuid4());msg=json.dumps({'apiVersion':2,'requestId':rid,'method':'services.call','params':{'serviceId':service,'method':method,'params':params}}).encode()
 with open(address,'r+b',buffering=0) as f:
  f.write(struct.pack('>I',len(msg))+msg);length=struct.unpack('>I',f.read(4))[0];data=bytearray()
  while len(data)<length:
   part=f.read(length-len(data));assert part;data.extend(part)
  f.write(b'\x01');reply=json.loads(data);assert reply['requestId']==rid;return reply['result']
def ok(method,params={}):
 reply=remote(method,params);assert 'Ok' in reply,(method,reply);return reply['Ok']
def play(source,title):return remote('play',{'track':{'id':0,'path':str(source),'title':title,'duration':40}})
def state():return ok('readState')
def until(predicate,timeout=3):
 deadline=time.monotonic()+timeout;last=None
 while time.monotonic()<deadline:
  last=predicate()
  if last:return last
  time.sleep(.05)
 raise AssertionError(f'Timed out waiting: {last}')
def elapsed_play(source,title):
 t=time.monotonic();result=play(source,title);return result,time.monotonic()-t
def assert_replaced(reply):assert 'Err' in reply and reply['Err']['code']=='CANCELLED',reply

def promptly_replace(mode,destination,title):
 entered,release=modes[mode]
 with concurrent.futures.ThreadPoolExecutor(2) as pool:
  slow=pool.submit(play,f'{origin}/{mode}.wav','Delayed synthetic audio');assert entered.wait(5),'HTTP fixture was not reached'
  try:
   replacement=pool.submit(elapsed_play,destination,title);answer,elapsed=replacement.result(timeout=2)
   assert 'Ok' in answer and elapsed<1.5 and not release.is_set(),(mode,elapsed,answer)
   assert_replaced(slow.result(timeout=2));assert state()['currentPath']==str(destination)
   print(f'{mode}: replacement completed in {elapsed:.3f}s before slow HTTP released',flush=True)
  finally:release.set()
  time.sleep(.2);assert state()['currentPath']==str(destination),'Old late response won after replacement'

def test_provider():
 plugin='org.mono.slow-provider-fixture';service=plugin+'.music';source=fixture/'provider-package';source.mkdir()
 manifest={'name':plugin,'version':'1.0.0','private':True,'type':'module','mono':{'plugin':{'schemaVersion':1,'apiVersion':2,'id':plugin,'name':'Synthetic slow source fixture','version':'1.0.0','minHostVersion':'1.0.0','dataVersion':1,'permissions':['runtime.host-js.execute'],'modules':[{'id':'service','runtime':'host-js','entry':'entry.mjs','required':True,'provides':[{'serviceId':service,'version':'3.0.0'}],'sourceContracts':{service:'music'}}]},'host':{'requires':[]}}}
 (source/'package.json').write_text(json.dumps(manifest),encoding='utf8')
 (source/'entry.mjs').write_text("const options=[{id:'wav',name:'WAV',available:true}];export function search(){return {tracks:[{id:'slow',title:'Synthetic slow metadata',artists:[],album:'',duration:40}],nextCursor:null};}export function qualities(){return {options,defaultQuality:'wav'};}export async function resolveMusic(){await httpRequest("+json.dumps(origin+'/provider.wav')+",JSON.stringify({method:'GET',binary:true}));return {url:"+json.dumps(origin+'/fast.wav')+",quality:{actualQuality:'wav',options}};}",encoding='utf8')
 package=fixture/'provider.mono-plugin';pack=subprocess.run(['node',str(repo/'scripts/pack-plugin.mjs'),str(source),str(package)],cwd=repo,capture_output=True,timeout=90,creationflags=flags);assert pack.returncode==0,(pack.stdout,pack.stderr)
 call('plugins','install',str(package));call('plugins','enable',plugin,'--grant-all')
 sources=call('sources','list');provider=next(x for x in sources if x.get('name')=='Synthetic slow source fixture' or x.get('pluginId')==plugin or x.get('serviceId')==service);provider_id=provider['id'];entered,release=modes['provider']
 with concurrent.futures.ThreadPoolExecutor(2) as pool:
  pending=pool.submit(remote,'play',{'track':{'id':0,'path':'plugin://'+provider_id+'/slow','title':'Synthetic provider','sourceProviderId':provider_id,'sourceId':'slow','duration':40,'sourceRaw':{'track':{'id':'slow','title':'Synthetic provider','artists':[],'album':'','duration':40}}}})
  try:
   assert entered.wait(5),pending.result() if pending.done() else 'Provider never started resolving'
   response,elapsed=pool.submit(elapsed_play,music,'Local during provider metadata request').result(timeout=2)
   assert 'Ok' in response and elapsed<1.5,(response,elapsed)
   assert_replaced(pending.result(timeout=2));assert not release.is_set() and state()['currentPath']==str(music)
   print(f'Host JS provider resolve: local activated in {elapsed:.3f}s and old provider call cancelled before API responded',flush=True)
  finally:release.set()
 time.sleep(.2);assert state()['currentPath']==str(music)
 call('plugins','disable',plugin)

try:
 print('Host fixture PID',call('start','--profile','all')['pid'],flush=True)
 test_provider()
 promptly_replace('headers',music,'Local while headers pending')
 promptly_replace('body',music,'Local while first bytes pending')
 promptly_replace('online-to-online',f'{origin}/fast.wav','New online while old pending')
 # A queue-only mutation also invalidates a pending preparation. It must
 # report the real queue-revision cancellation, not skip or stop active playback.
 entered,release=modes['revision']
 with concurrent.futures.ThreadPoolExecutor(2) as pool:
  pending=pool.submit(play,f'{origin}/revision.wav','Superseded by queue edit');assert entered.wait(5)
  try:
   change=remote('append',{'track':{'id':0,'path':str(music),'title':'Fixture queue entry','duration':40}},service='mono.playback-queue-host-service');assert 'Ok' in change,change
   cancelled=pending.result(timeout=3);assert_replaced(cancelled)
   assert cancelled['Err']['details']['cause']=='queue-revision',cancelled
   print('Queue edit: rejected obsolete preparation with CANCELLED / queue-revision',flush=True)
  finally:release.set()
 # Restore a known local source and verify ordinary next/previous requests
 # work normally after a cancellation without an application failure.
 call('play','--file',str(music))
 other=fixture/'fixture-next.wav';shutil.copy2(music,other)
 queue=[{'id':0,'path':str(music),'title':'Synthetic A','duration':40},{'id':0,'path':str(other),'title':'Synthetic B','duration':40}]
 replaced=remote('replaceQueue',{'tracks':queue,'playbackMode':'repeat','crossfadePlayback':False,'crossfadeDurationMs':3000}, service='mono.playback-queue-host-service');assert 'Ok' in replaced,replaced
 assert 'Ok' in play(music,'Synthetic A')
 assert 'Ok' in remote('next',{},service='mono.playback-queue-host-service')
 until(lambda:state()['currentPath']==str(other) and state()['isPlaying'])
 assert 'Ok' in remote('previous',{},service='mono.playback-queue-host-service')
 until(lambda:state()['currentPath']==str(music) and state()['isPlaying'])
 print('Normal next and previous work after typed cancellation',flush=True)
 # A partially cached online track has already been activated. Its decoder may
 # block waiting for missing bytes; switching must wake it so new local PCM moves.
 entered,release=modes['midstream']
 with concurrent.futures.ThreadPoolExecutor(2) as pool:
  active=pool.submit(play,f'{origin}/midstream.wav','Active slow stream')
  try:
   assert entered.wait(5);assert 'Ok' in active.result(timeout=3)
   until(lambda:state().get('isBuffering'),timeout=5)
   answer,elapsed=pool.submit(elapsed_play,music,'Local after stream stalled').result(timeout=2)
   assert 'Ok' in answer and elapsed<1.5,(elapsed,answer)
   until(lambda:(s if (s:=state())['currentPath']==str(music) and s['isPlaying'] and s['position']>.2 else None),timeout=2)
   print(f'Active streaming underrun: local activated in {elapsed:.3f}s; actual local audio clock advances before stalled stream released',flush=True)
  finally:release.set()
 # An explicit stop must invalidate the pending online source as well.
 entered,release=modes['stop']
 with concurrent.futures.ThreadPoolExecutor(2) as pool:
  pending=pool.submit(play,f'{origin}/stop.wav','Stop pending stream');assert entered.wait(5)
  try:
   started=time.monotonic();assert 'Ok' in remote('stop',{'fade':False});assert time.monotonic()-started<1.5
   assert_replaced(pending.result(timeout=2));assert not state()['isPlaying']
  finally:release.set()
  time.sleep(.2);assert not state()['isPlaying'],'Late source activation after stop'
 print('MONO_PLAYBACK_LATEST_SOURCE_WINS_PASS',flush=True)
finally:
 for _,release in modes.values():release.set()
 try:call('stop')
 finally:server.shutdown();server.server_close()
