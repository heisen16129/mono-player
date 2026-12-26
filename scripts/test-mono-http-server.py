"""End-to-end common HTTP service: actual host, package, isolated worker and Web.

Tests use a new empty portable store and a synthetic loopback-only HTTP plugin.
No user library, music, credentials or physical network device are accessed.
"""
import ctypes,json,os,shutil,socket,subprocess,tempfile,time,urllib.request
from pathlib import Path

repo=Path(__file__).resolve().parent.parent
tmp=(repo/".tmp").resolve();tmp.mkdir(exist_ok=True)
fixture=Path(tempfile.mkdtemp(prefix="mono-http-server-fixture-",dir=tmp)).resolve()
assert fixture.parent==tmp
for name,project in [("mono-player","mono-desktop"),("mono-host","mono-host"),("mono-cli","mono-cli")]:
    shutil.copy2(repo/"src"/project/"target"/"release"/(name+".exe"),fixture/(name+".exe"))
data=fixture/"data"
for name in ("database","cache","webview"):(data/name).mkdir(parents=True)
(data/".mono-player-v1").touch()
env={**os.environ,"MONO_WEB_ENABLED":"0","MONO_WEB_OPEN":"0"}
hidden=getattr(subprocess,"CREATE_NO_WINDOW",0)
cli=fixture/"mono-cli.exe"
def call(*args,ok=True):
    result=subprocess.run([str(cli),"--json",*args],cwd=fixture,env=env,capture_output=True,
                          encoding="utf-8",errors="replace",timeout=45,creationflags=hidden)
    if not ok:
        assert result.returncode!=0,(args,result.stdout);return result
    assert result.returncode==0,(args,result.stdout,result.stderr)
    return json.loads(result.stdout)
def free_port():
    with socket.socket() as sock:
        sock.bind(("127.0.0.1",0));return sock.getsockname()[1]
def fetch(port):
    with urllib.request.build_opener(urllib.request.ProxyHandler({})).open(f"http://127.0.0.1:{port}/",timeout=2) as response:
        return json.load(response)
def wait_http(port):
    deadline=time.monotonic()+15
    while time.monotonic()<deadline:
        try:return fetch(port)
        except (OSError,ValueError):time.sleep(.15)
    raise AssertionError(f"HTTP worker {port} did not start")
def wait_closed(port):
    deadline=time.monotonic()+8
    while time.monotonic()<deadline:
        with socket.socket() as sock:
            sock.settimeout(.15)
            if sock.connect_ex(("127.0.0.1",port))!=0:return
        time.sleep(.1)
    raise AssertionError(f"HTTP listener {port} survived disable")

plugin="org.mono.http-fixture"
source=fixture/"plugin";source.mkdir()
port=free_port();web_port=free_port()
manifest={
    "name":plugin,"version":"1.0.0","private":True,"type":"module",
    "mono":{"plugin":{"schemaVersion":1,"apiVersion":2,"id":plugin,"name":"HTTP fixture",
        "version":"1.0.0","minHostVersion":"0.1.0","dataVersion":1,
        "permissions":["runtime.host-js.execute","services.call"],"modules":[{
            "id":"server","runtime":"host-js","entry":"entry.mjs","required":True,"http":True,
            "provides":[{"serviceId":plugin+".connection","version":"1.0.0"}],
            "remoteContract":"remote.json"}]},
        "host":{"requires":[{"serviceId":"mono.http-server","version":"^1.0.0"}]}}}
(source/"package.json").write_text(json.dumps(manifest),encoding="utf-8")
(source/"remote.json").write_text(json.dumps([{"serviceId":plugin+".connection","version":"1.0.0","methods":{
    "connection":{"input":{"type":"object","properties":{},"additionalProperties":False},"output":{"type":"object"}}
}}]),encoding="utf-8")
script=r"""
let info;
const replies=new Map();
const alphabet='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
function encode(text){
  const bytes=new TextEncoder().encode(text);let out='';
  for(let i=0;i<bytes.length;i+=3){
    const a=bytes[i],b=bytes[i+1]||0,c=bytes[i+2]||0,n=(a<<16)|(b<<8)|c;
    out+=alphabet[(n>>18)&63]+alphabet[(n>>12)&63]+(i+1<bytes.length?alphabet[(n>>6)&63]:'=')+(i+2<bytes.length?alphabet[n&63]:'=');
  }return out;
}
export async function onStart(){info=await http.listen({host:'127.0.0.1',port:FIXTURE_PORT});}
export function connection(){return info;}
export async function handleHttp(request){
  const reply=JSON.parse(await hostRequest('services.call',JSON.stringify({
    serviceId:'mono.http-server',method:'listeners',params:{}
  })));
  if(!reply.ok)throw Error(reply.error.message);
  replies.set(request.id,encode(JSON.stringify({pid:info.pid,port:info.port,listeners:reply.data})));
  return {status:200,headers:{'content-type':'application/json'},stream:true};
}
export function readHttp(request){const value=replies.get(request.id);replies.delete(request.id);return value?{done:false,data:value}:{done:true};}
export function cancelHttp(request){replies.delete(request.id);return null;}
""".replace("FIXTURE_PORT",str(port))
(source/"entry.mjs").write_text(script,encoding="utf-8")
package=fixture/"fixture.mono-plugin"
result=subprocess.run(["node",str(repo/"scripts"/"pack-plugin.mjs"),str(source),str(package)],cwd=repo,capture_output=True,
                      encoding="utf-8",errors="replace",timeout=90,creationflags=hidden)
assert result.returncode==0,(result.stdout,result.stderr)
passed=False
try:
    status=call("start","--profile","all");pid=status["pid"]
    ids={entry["manifest"]["id"] for entry in call("plugins","list")}
    assert "mono.http-server" in ids and "mono.webserver" not in ids,ids
    assert call("web","status")["enabled"] is False
    call("plugins","install",str(package));call("plugins","enable",plugin,"--grant-all")
    result=wait_http(port);assert result["pid"]!=pid and result["port"]==port,result
    assert result["listeners"]==[{"owner":plugin,"host":"127.0.0.1","port":port,"pid":result["pid"]}],result
    print("Worker HTTP service registered with actual Host, independent PID",result["pid"],flush=True)
    assert call("web","start","--port",str(web_port))["enabled"]
    with urllib.request.build_opener(urllib.request.ProxyHandler({})).open(f"http://127.0.0.1:{web_port}/",timeout=5) as res:assert res.status==200
    assert fetch(port)==result
    assert not call("web","stop")["enabled"]
    wait_closed(web_port);assert fetch(port)==result
    assert call("status")["pid"]==pid
    call("plugins","disable",plugin);wait_closed(port)
    call("plugins","enable",plugin,"--grant-all");again=wait_http(port)
    assert again["pid"]!=result["pid"] and again["port"]==port,again
    assert again["listeners"]==[{"owner":plugin,"host":"127.0.0.1","port":port,"pid":again["pid"]}]
    call("plugins","disable",plugin);wait_closed(port)
    assert not call("stop")["running"]
    passed=True
    print("MONO_HTTP_SERVER_UNIFIED_PASS: shared registration, independent socket, Web stop isolation, revocation, reactivation",flush=True)
finally:
    if not passed:
        try:
            if call("status")["running"]:call("stop")
        except Exception as error:print("Fixture cleanup warning",error)
        print("Fixture retained",fixture)
        log=data/"mono-cli.log"
        if log.is_file():print(log.read_text(encoding="utf-8",errors="replace")[-6000:])
    else:
        for _ in range(20):
            try:shutil.rmtree(fixture);break
            except PermissionError:time.sleep(.15)
