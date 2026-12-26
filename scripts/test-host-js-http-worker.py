"""Exercise actual QuickJS worker executable using synthetic, non-musical fixture data.
Usage: python scripts/test-host-js-http-worker.py <mono-player.exe> [bundle-entry.mjs]
No existing Mono process or player profile is accessed.
"""
import sys, subprocess, threading, queue, json, tempfile, urllib.request, urllib.error, urllib.parse, ipaddress, time, wave, os, uuid
from pathlib import Path

def check(value, label):
    if not value:
        raise AssertionError(label)
    print("PASS", label, flush=True)

class Worker:
    def __init__(self, binary, source, methods, host, media_allowed=True):
        self.host = host
        self.http_registrations = {}
        self.http_lock = threading.Lock()
        self.http_calls = []
        self.inbox = queue.Queue()
        self.lock = threading.Lock()
        self.serial = 0
        self.errors = []
        self.process = subprocess.Popen(
            [str(binary), "--mono-host-js-worker"], stdin=subprocess.PIPE, stdout=subprocess.PIPE,
            stderr=subprocess.PIPE, encoding="utf-8", errors="replace", bufsize=1,
            creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
        )
        threading.Thread(target=self.reader, daemon=True).start()
        threading.Thread(target=self.drain, daemon=True).start()
        try:
            self.call("", {"source": source, "methods": methods, "mediaAllowed": media_allowed}, "init")
            self.call("onStart", None)
        except Exception:
            self.close()
            raise
    def drain(self):
        for line in self.process.stderr:
            self.errors.append(line)
            self.errors = self.errors[-30:]
    def reader(self):
        for line in self.process.stdout:
            try:
                frame = json.loads(line)
                if frame["kind"] == "host":
                    threading.Thread(target=self.reply_to_host,args=(frame,),daemon=True).start()
                else:
                    self.inbox.put(frame)
            except Exception as exc:
                self.inbox.put({"error": str(exc)})
        self.inbox.put({"error": "worker ended"})
    def reply_to_host(self,frame):
        try:
            method, payload = frame["method"], frame["input"]
            if method == "services.call" and payload.get("serviceId") == "mono.http-server":
                data = self.http_broker(payload["method"], payload["params"])
            else:
                data = self.host(method, payload)
            result = {"ok": True, "data": data}
        except Exception as exc:
            result = {"ok": False, "error": {"code": "unsupported", "message": str(exc)}}
        try:
            self.send({"kind": "reply", "id": frame["id"], "ok": True, "data": result})
        except (OSError,ValueError):
            pass
    def http_broker(self, method, params):
        with self.http_lock:
            self.http_calls.append(method)
            if method == "reserveListener":
                assert params["host"] in ("127.0.0.1","0.0.0.0")
                assert not self.http_registrations
                key=uuid.uuid4().hex
                self.http_registrations[key]=dict(params,requested=params["port"])
                return {"listenerId":key}
            if method == "registerListener":
                item=self.http_registrations[params["listenerId"]]
                assert item["requested"] in (0,params["port"])
                assert params["port"] > 0 and params["pid"]==self.process.pid
                item.update(port=params["port"],pid=params["pid"])
                return None
            if method == "releaseListener":
                self.http_registrations.pop(params["listenerId"],None)
                return None
            if method == "listeners":
                return list(self.http_registrations.values())
            raise AssertionError("Unexpected HTTP registration: "+method)
    def send(self, frame):
        with self.lock:
            self.process.stdin.write(json.dumps(frame, ensure_ascii=False) + "\n")
            self.process.stdin.flush()
    def call(self, method, value=None, kind="call"):
        self.serial += 1
        rid = str(self.serial)
        self.send({"kind": kind, "id": rid, "method": method, "input": value})
        try:
            reply = self.inbox.get(timeout=18)
        except queue.Empty:
            raise AssertionError("Worker timed out: " + "".join(self.errors[-5:]))
        if reply.get("id") != rid or not reply.get("ok"):
            raise AssertionError(f"{method} failed: {reply}; stderr: {''.join(self.errors[-5:])}")
        return reply.get("data")
    def close(self):
        self.process.stdin.close()
        try:
            self.process.wait(timeout=5)
        except subprocess.TimeoutExpired:
            self.process.terminate()
            self.process.wait(timeout=5)
        check(self.process.poll() is not None, "isolated process exits on pipe close")

def request(url, method="GET", headers=None, data=None):
    req=urllib.request.Request(url,method=method,headers=headers or {},data=data)
    try:
        return urllib.request.build_opener(urllib.request.ProxyHandler({})).open(req,timeout=8)
    except urllib.error.HTTPError as err:
        return err

def permission_modes(binary):
    # HTTP is a module capability. Actual callback exports determine the HTTP
    # protocol; source.media.read is data authorization, never a protocol selector.
    generic = r"""
let info;
const call = async (name, data) => JSON.parse(await hostRequest(name,JSON.stringify(data)));
export async function onStart(){
  info=(await call('http.listen',{host:'127.0.0.1',port:0})).data;
  for (const name of ['media.prepareTrack','media.track','media.transcodePlan','http.events.publish']) {
    const reply=await call(name,{trackId:1});
    if(reply.ok)throw Error('Generic HTTP must not expose private media transport: '+name);
  }
}
export function connection(){return info;}
export function handleHttp(){return {status:204,headers:{},stream:false};}
export function readHttp(){return {done:true};}
export function cancelHttp(){return null;}
"""
    requests=[]
    def unexpected(method, params):
        requests.append(method)
        raise AssertionError('private media request reached host: '+method)
    for media_allowed in (False,True):
        worker=Worker(binary,generic,['connection'],unexpected,media_allowed=media_allowed)
        try:
            info=worker.call('connection',{})
            check('mediaToken' not in info,'generic HTTP remains generic with media grant '+str(media_allowed))
            with request(info['localOrigin']+'/api/v1/example') as response:
                check(response.status==204,'generic plugin owns HTTP dispatch with media grant '+str(media_allowed))
        finally: worker.close()
    check(not requests,'private media requests never forwarded by generic transport')
    media = r"""
export function connection(){return {};}
export function openMedia(){return null;}
export function handleControl(){return {status:200,body:'{}'};}
"""
    try:
        worker=Worker(binary,media,['connection'],unexpected,media_allowed=False)
    except AssertionError as exc:
        check('source.media.read' in str(exc),'media exports without data grant fail closed')
    else:
        worker.close(); raise AssertionError('media protocol incorrectly started without source.media.read')

def fixture(binary):
    with tempfile.TemporaryDirectory(prefix="mono-quickjs-worker-test-") as folder:
        path=Path(folder)/"silence.wav"
        with wave.open(str(path),"wb") as w:
            w.setnchannels(1);w.setsampwidth(2);w.setframerate(8000);w.writeframes(b"\x00\x00"*8000)
        data=path.read_bytes()
        calls=[]
        def host(method, params):
            calls.append(method)
            if method=="media.track" and params=={"trackId":1}:
                return {"path":str(path)}
            raise AssertionError(method)
        key="0123456789abcdef0123456789abcdef"
        source=r"""
let info, prepared;
const host=async(method,params)=>{
  const result=JSON.parse(await hostRequest(method,JSON.stringify(params)));
  if(!result.ok)throw Error(result.error.message);
  return result.data;
};
export async function onStart(){
  info=await host('http.listen',{host:'0.0.0.0',port:0});
  prepared=await host('media.prepareTrack',{trackId:1});
}
export function connection(){return info}
export async function handleControl(input){
  if(input.path==='/api/ping')return {status:200,body:JSON.stringify({path:input.path})};
  if(input.path==='/api/publish'){
    await host('http.events.publish',{data:{watchId:'one',status:{state:'playing'}}});
    return {status:200,body:'{}'};
  }
  return {status:404,body:'{}'};
}
export function openMedia(input){
  return input.path==='/api/v1/streams/0123456789abcdef0123456789abcdef' ?
    {kind:'prepared',key:prepared.key}: null;
}
"""
        worker=Worker(binary,source,["connection","handleControl","openMedia"],host)
        try:
            i=worker.call("connection",{})
            control=i["controlOrigin"]; media=i["localOrigin"]
            headers={"Authorization":"Bearer "+i["controlToken"]}
            url=media+"/api/v1/streams/"+key+"?access_token="+i["mediaToken"]
            check(control == media, "control and media use the exact same listener port")
            check(request(control+"/api/ping").status==401,"control rejects missing authorization")
            check(request(control+"/api/ping",headers={"Authorization":"Bearer "+i["mediaToken"]}).status==401,
                  "media capability cannot authorize control")
            candidates = [addr for addr in i["addresses"] if ipaddress.ip_address(urllib.parse.urlsplit(addr).hostname).is_private]
            if candidates:
                local_host = urllib.parse.urlsplit(control).netloc
                # This is the computer's own LAN interface, not an external host.
                try:
                    with request(candidates[0]+"/api/ping",headers={**headers,"Host":local_host,"Origin":"http://localhost:1420"}) as res:
                        check(res.status==403,"LAN control rejected despite correct bearer and spoofed loopback Host")
                    with request(candidates[0]+"/api/v1/streams/"+key+"?access_token="+i["mediaToken"],headers={"Range":"bytes=2-19"}) as res:
                        check(res.status==206 and res.read()==data[2:20],"LAN media Range on the same port")
                except (OSError,TimeoutError) as exc:
                    print("LAN interface unavailable to integration fixture:",str(exc),flush=True)
            else:
                print("No private LAN interface in fixture",flush=True)
            check(request(control+"/api/ping",headers={**headers,"Origin":"https://example.invalid"}).status==403,"control rejects untrusted origin")
            with request(control+"/api/ping",headers={**headers,"Origin":"http://localhost:1420"}) as res:
                check(res.status==200 and json.load(res)["path"]=="/api/ping","control directly hits plugin script")
                check(res.headers["Access-Control-Allow-Origin"]=="http://localhost:1420","local UI CORS")
            with request(control+"/events",headers=headers) as event:
                check(event.readline()==b"\n","event stream immediately opens")
                check(request(control+"/api/publish",method="POST",headers=headers,data=b"{}").status==200,"plugin publishes direct events")
                check(json.loads(event.readline())["status"]["state"]=="playing","event delivered without parent gateway")
            check(request(url.split("?")[0]).status==403,"media rejects missing token")
            check(request(url.replace(i["mediaToken"],"incorrect")).status==403,"media rejects wrong token")
            with request(url,method="HEAD") as res:
                check(res.status==200 and int(res.headers["Content-Length"])==len(data),"local media HEAD")
            with request(url,headers={"Range":"bytes=2-19"}) as res:
                check(res.status==206 and res.read()==data[2:20],"local media Range exact bytes")
            with request(url) as res:
                check(res.status==200 and res.read()==data,"local file streamed directly")
            check(calls==["media.track"],"no host call during audio fetch, control, or status streaming")
            check(worker.process.pid!=os.getpid(),"distinct process PID")
        finally:
            worker.close()
        for address in set([control,media]):
            try:
                request(address+"/api/ping")
            except OSError:
                print("PASS listener closed:",address,flush=True)
            else:
                raise AssertionError("Listener still running")

def package(binary, entry):
    records={}
    audio_calls=[]
    track={"id":7,"title":"silence fixture","artist":["fixture"],"album":"","duration":3}
    methods={
        "mono.library-host-service":["list"],
        "mono.favorite-host-service":["favorites","addFavorite","removeFavorite"],
        "mono.playlist-host-service":["playlists","editPlaylistTracks"],
        "mono.music-source-host-service":["listSources","search","qualities","resolveMusic"],
    }
    def host(method, input):
        if method=="storage.kv.get":
            return {"value":records.get((input["collection"],input["key"]))}
        if method=="storage.kv.set":
            records[input["collection"],input["key"]]=input["value"]; return None
        if method=="services.resolve":
            ns=input["serviceId"]
            return {"handle":ns,"methods":{m:{} for m in methods[ns]}}
        if method=="services.release":
            return None
        if method=="services.call":
            name=input["method"]
            if name=="write" and input.get("serviceId")=="mono.log-host-service": return True
            if name=="favorites": return {"items":[]}
            if name=="list": return [track]
            if name in ("playlists","listSources"): return []
            if name=="prepareStream":
                assert input["serviceId"]=="mono.audio-transcode-host-service"
                audio_calls.append(input["params"])
                return {"key":"0123456789abcdef0123456789abcdef","preflight":True}
        raise AssertionError(method + " " + str(input))
    worker=Worker(binary,entry.read_text(encoding="utf-8"),["connection","handleControl","openMedia"],host)
    try:
        info=worker.call("connection",{})
        headers={"Authorization":"Bearer "+info["token"]}
        with request(info["origin"]+"/api/config",headers=headers) as r:
            result=json.load(r)
            check(r.status==200 and result["success"],"real MiOT bundle config route")
            check(result["data"]["server_host_mode"]=="auto","actual settings returned on direct HTTP")
        with request(info["origin"]+"/api/accounts",headers=headers) as r:
            check(r.status==200 and json.load(r)["success"],"actual MiOT accounts route")
        # Execute the actual packaged QuickJS exports, not a rebuilt JS mock.
        selection=worker.call("openMedia",{"method":"GET","path":"/api/v1/songs/1/play","query":"seek=1&speed=1.5&normalize=1","range":None})
        check(selection=={"kind":"transcoded","key":"0123456789abcdef0123456789abcdef"},"packaged MiOT delegates transcoding to the public service")
        check(audio_calls==[{"source":{"trackId":7},"options":{"seek":1,"speed":1.5,"normalize":True}}],"actual package sends exact seek/tempo/normalization options")
    finally:
        worker.close()

if __name__=="__main__":
    binary=Path(sys.argv[1]).resolve()
    if b"--mono-host-js-worker" not in binary.read_bytes():
        raise SystemExit("Build the new worker executable before testing")
    permission_modes(binary)
    fixture(binary)
    if len(sys.argv)>2: package(binary, Path(sys.argv[2]).resolve())
    print("HOST_JS_HTTP_WORKER_PASS",flush=True)
