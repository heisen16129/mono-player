"""Actual Mono Host + packaged MCP plugin, using only a fresh isolated data root.
The production package is installed verbatim via CLI. Configure a random local
port/token before enabling through the existing authenticated Remote API.
"""
import csv,hashlib,importlib.util,json,os,shutil,socket,struct,subprocess,tempfile,time,uuid
from pathlib import Path

repo=Path(__file__).resolve().parent.parent;tmp=(repo/'.tmp').resolve();tmp.mkdir(exist_ok=True)
fixture=Path(tempfile.mkdtemp(prefix='mono-mcp-contribution-fixture-',dir=tmp)).resolve();assert fixture.parent==tmp
for name,project in [('mono-player','mono-desktop'),('mono-host','mono-host'),('mono-cli','mono-cli')]:
    shutil.copy2(repo/'src'/project/'target'/'release'/(name+'.exe'),fixture/(name+'.exe'))
data=fixture/'data'
for name in ('database','cache','webview'):(data/name).mkdir(parents=True)
(data/'.mono-player-v1').touch()
package=(repo/'plugins/mono-mcp/org.mono.mcp-1.0.3.mono-plugin').resolve()
cli=fixture/'mono-cli.exe';hidden=getattr(subprocess,'CREATE_NO_WINDOW',0);env={**os.environ,'MONO_WEB_ENABLED':'0','MONO_WEB_OPEN':'0'}
plugin='org.mono.mcp';manager='mono.plugin-manager-host-service';passed=False;desktop=None
spec=importlib.util.spec_from_file_location('mcp_http_fixture',Path(__file__).with_name('test-mcp-quickjs-http.py'))
module=importlib.util.module_from_spec(spec);spec.loader.exec_module(module)

def call(*args):
    r=subprocess.run([str(cli),'--json',*args],cwd=fixture,env=env,capture_output=True,timeout=45,creationflags=hidden)
    assert r.returncode==0,(args,r.stderr.decode('utf8','replace'));return json.loads(r.stdout)

def read_exact(pipe,n):
    result=b''
    while len(result)<n:
        part=pipe.read(n-len(result))
        if not part:raise OSError('Fixture pipe closed')
        result+=part
    return result

# Same per-user authorized local Remote transport as CLI, scoped to this
# fixture's canonical data path, never the user's running Host.
sid=next(csv.reader(subprocess.check_output(['whoami','/user','/fo','csv','/nh'],creationflags=hidden).decode('utf8','replace').strip().splitlines()))[1]
key=str(data.resolve()).replace('/','\\').lower();address=r'\\.\pipe\mono-cli-v1-'+sid+'-'+hashlib.sha256(key.encode()).hexdigest()
def remote(service,method,params):
    request_id=uuid.uuid4().hex;request=json.dumps({'apiVersion':2,'requestId':request_id,'method':'services.call','params':{'serviceId':service,'method':method,'params':params}},separators=(',',':')).encode()
    with open(address,'r+b',buffering=0) as pipe:
        pipe.write(struct.pack('!I',len(request))+request)
        response=json.loads(read_exact(pipe,struct.unpack('!I',read_exact(pipe,4))[0]));pipe.write(b'\x01')
    assert response['requestId']==request_id;assert 'Ok' in response['result'],response['result'];return response['result']['Ok']

def closed(port):
    deadline=time.monotonic()+12
    while time.monotonic()<deadline:
        with socket.socket() as s:
            s.settimeout(.2)
            if s.connect_ex(('127.0.0.1',port))!=0:return
        time.sleep(.15)
    raise AssertionError('Test MCP listener survived disable')

def connected(port,token):
    deadline=time.monotonic()+30
    while time.monotonic()<deadline:
        try:
            client=module.Client(f'http://127.0.0.1:{port}/mcp',token);client.init();return client
        except (OSError,AssertionError,ValueError):time.sleep(.25)
    raise AssertionError('Actual MCP worker did not start')

try:
    pid=call('start','--profile','all')['pid'];call('plugins','install',str(package))
    item=next(x for x in call('plugins','list') if x['manifest']['id']==plugin);assert item['manifest']['version']=='1.0.3'
    config=remote(manager,'getConfig',{'pluginId':plugin,'packageRevision':item['revision']})
    with socket.socket() as s:s.bind(('127.0.0.1',0));port=s.getsockname()[1]
    token=uuid.uuid4().hex+uuid.uuid4().hex
    saved=remote(manager,'saveConfig',{'pluginId':plugin,'packageRevision':item['revision'],'revision':config['revision'],'value':{'port':port,'accessToken':token,'requestTimeoutMs':5000}})
    assert saved['value']['port']==port;call('plugins','enable',plugin,'--grant-all')
    client=connected(port,token)
    result,_=client.rpc('tools/list',{});names={tool['name'] for tool in result['tools']}
    assert 'mono.library-host-service__list' in names and 'mono.playback-host-service__pause' in names,names
    assert len(names)==len(result['tools'])
    result,_=client.rpc('tools/call',{'name':'mono.library-host-service__list','arguments':{}})
    assert json.loads(result['content'][0]['text'])==[],result
    result,_=client.rpc('tools/call',{'name':'mono.playback-host-service__isPlaying','arguments':{}})
    assert json.loads(result['content'][0]['text']) is False,result
    result,_=client.rpc('resources/list',{});uris={resource['uri'] for resource in result['resources']}
    # CLI's native profile intentionally mounts fewer services than the full
    # application profile. Download is available headless; the sleep timer
    # is loaded when the shared Desktop application profile attaches.
    assert 'mono-mcp://mono.download-host-service/tasks' in uris,uris
    result,_=client.rpc('resources/read',{'uri':'mono-mcp://mono.download-host-service/tasks'})
    assert isinstance(json.loads(result['contents'][0]['text']),dict)
    print('Actual headless Host catalog:',len(names),'authorized tools,',len(uris),'resources; library/playback/download calls passed',flush=True)
    # Grant fewer permissions to exactly the same installed package; directory
    # filtering and call authorization must remain the Host's responsibility.
    call('plugins','disable',plugin);closed(port)
    call('plugins','enable',plugin,'--grant','runtime.host-js.execute','--grant','runtime.ui.execute','--grant','config.read','--grant','services.call','--grant','library.read')
    client=connected(port,token);result,_=client.rpc('tools/list',{});restricted={tool['name'] for tool in result['tools']}
    assert 'mono.library-host-service__list' in restricted and 'mono.playback-host-service__pause' not in restricted,restricted
    result,_=client.rpc('tools/call',{'name':'mono.playback-host-service__pause','arguments':{}});assert result['isError'] is True
    print('Restricted grants:',len(restricted),'tools; unauthorized playback action absent and denied',flush=True)
    call('plugins','disable',plugin);closed(port);call('plugins','enable',plugin,'--grant-all');client=connected(port,token)
    with (fixture/'desktop.log').open('ab') as log:
        desktop=subprocess.Popen([str(fixture/'mono-player.exe')],cwd=fixture,env=env,stdin=subprocess.DEVNULL,stdout=log,stderr=log,creationflags=hidden)
    deadline=time.monotonic()+40
    while time.monotonic()<deadline:
        result,_=client.rpc('resources/list',{});uris={resource['uri'] for resource in result['resources']}
        if 'mono-mcp://mono.sleep-timer-host-service/state' in uris:break
        time.sleep(.4)
    assert 'mono-mcp://mono.sleep-timer-host-service/state' in uris,uris
    result,_=client.rpc('resources/read',{'uri':'mono-mcp://mono.sleep-timer-host-service/state'})
    assert json.loads(result['contents'][0]['text'])['isActive'] is False
    result,_=client.rpc('tools/list',{});full_names={tool['name'] for tool in result['tools']}
    assert call('status')['pid']==pid
    print('Desktop attached same Host; full application catalog:',len(full_names),'tools,',len(uris),'resources; timer resource passed',flush=True)
    assert call('status')['pid']==pid;assert not call('stop')['running'];desktop.wait(timeout=15);desktop=None;closed(port);passed=True
    print('MONO_MCP_CONTRIBUTIONS_PASS: actual package, Host authorization, Remote calls, resource read and worker revocation',flush=True)
finally:
    try:
        if call('status')['running']:call('stop')
    except Exception as exc:print('Fixture cleanup warning:',str(exc))
    if desktop is not None and desktop.poll() is None:
        try:desktop.wait(timeout=10)
        except subprocess.TimeoutExpired:desktop.terminate();desktop.wait(timeout=10)
    if passed:
        for _ in range(20):
            try:shutil.rmtree(fixture);break
            except PermissionError:time.sleep(.2)
    else:
        print('Fixture retained:',fixture)
        log=data/'mono-cli.log'
        if log.is_file():print(log.read_text(encoding='utf8',errors='replace')[-5000:])
