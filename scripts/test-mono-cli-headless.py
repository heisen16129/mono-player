"""End-to-end CLI/host smoke test. Uses a new empty portable store, never user data."""
from pathlib import Path
import ctypes, json, os, shutil, subprocess, tempfile, time, sys, socket, urllib.request, urllib.error
from ctypes import wintypes

repo=Path(__file__).resolve().parent.parent
tmp=(repo/".tmp").resolve()
tmp.mkdir(exist_ok=True)
fixture=Path(tempfile.mkdtemp(prefix="mono-headless-fixture-",dir=tmp)).resolve()
assert fixture.is_relative_to(tmp) and fixture.parent==tmp
player=fixture/"mono-player.exe"
cli=fixture/"mono-cli.exe"
host=fixture/"mono-host.exe"
shutil.copy2(repo/"src/mono-desktop/target/release/mono-player.exe",player)
shutil.copy2(repo/"src/mono-cli/target/release/mono-cli.exe",cli)
shutil.copy2(repo/"src/mono-host/target/release/mono-host.exe",host)
data=fixture/"data"
for name in ("database","cache","webview"):
    (data/name).mkdir(parents=True)
(data/".mono-player-v1").touch()
env=os.environ.copy()
test_web="--web" in sys.argv
test_toggle="--toggle-web" in sys.argv
env["MONO_WEB_ENABLED"]="1" if test_web else "0"
if test_web:
    with socket.socket() as reserved:
        reserved.bind(("127.0.0.1",0))
        web_port=reserved.getsockname()[1]
    env["MONO_WEB_PORT"]=str(web_port)
    origin=f"http://127.0.0.1:{web_port}"
    opener=urllib.request.build_opener(urllib.request.ProxyHandler({}))
env["MONO_WEB_OPEN"]="0"
CREATE_NO_WINDOW=getattr(subprocess,"CREATE_NO_WINDOW",0)

def call(*args,ok=True):
    result=subprocess.run([str(cli),"--json",*args],cwd=fixture,env=env,capture_output=True,
                          encoding="utf-8",errors="replace",timeout=40,creationflags=CREATE_NO_WINDOW)
    if ok:
        assert result.returncode==0,(args,result.returncode,result.stdout,result.stderr)
        return json.loads(result.stdout)
    assert result.returncode!=0,(args,result.stdout)
    return result

import csv, hashlib, struct, uuid
sid_result=subprocess.run(["whoami.exe","/user","/fo","csv","/nh"],capture_output=True,
                          encoding="utf-8",errors="replace",timeout=5,check=True)
sid=next(csv.reader(sid_result.stdout.strip().splitlines()))[1]
address=r"\\.\pipe\mono-cli-v1-"+sid+"-"+hashlib.sha256(str(data).lower().encode("utf-8")).hexdigest()
def raw(method,params):
    rid=str(uuid.uuid4())
    msg=json.dumps({"apiVersion":2,"requestId":rid,"method":method,"params":params}).encode("utf-8")
    with open(address,"r+b",buffering=0) as stream:
        def read_exact(size):
            result=bytearray()
            while len(result)<size:
                part=stream.read(size-len(result))
                if not part:raise EOFError("Local Remote response ended")
                result.extend(part)
            return result
        stream.write(struct.pack(">I",len(msg))+msg)
        size=struct.unpack(">I",read_exact(4))[0]
        result=json.loads(read_exact(size))
        stream.write(b"\x01")
        assert result["requestId"]==rid
        return result["result"]
def remote(service,method,params={}):
    result=raw("services.call",{"serviceId":service,"method":method,"params":params})
    assert "Ok" in result,(service,method,result)
    return result["Ok"]

pid=None
passed=False
try:
    assert call("status")["running"] is False
    missing=call("songs","list",ok=False)
    assert "mono-cli start" in missing.stderr
    assert call("status")["running"] is False
    first=call("start","--profile","offline")
    assert first["running"] and first["host"]=="headless" and first["profile"]=="offline",first
    pid=int(first["pid"])
    process=subprocess.run(["powershell","-NoProfile","-Command",
        f"$p=Get-CimInstance Win32_Process -Filter 'ProcessId={pid}'; "
        "$v=Get-Process -Id $p.ProcessId; "
        "[pscustomobject]@{path=$p.ExecutablePath; command=$p.CommandLine; window=$v.MainWindowHandle.ToInt64()} | ConvertTo-Json -Compress"],
        capture_output=True,encoding="utf-8",errors="replace",timeout=15,creationflags=CREATE_NO_WINDOW)
    assert process.returncode==0,process.stderr
    info=json.loads(process.stdout)
    assert Path(info["path"]).resolve()==host.resolve() and "--headless" in info["command"],info
    # The independent host must have no Tauri window or WebView2 process.
    user32=ctypes.WinDLL("user32",use_last_error=True)
    enum_cb=ctypes.WINFUNCTYPE(wintypes.BOOL,wintypes.HWND,wintypes.LPARAM)
    user32.EnumWindows.argtypes=[enum_cb,wintypes.LPARAM]
    user32.GetWindowThreadProcessId.argtypes=[wintypes.HWND,ctypes.POINTER(wintypes.DWORD)]
    user32.IsWindowVisible.argtypes=[wintypes.HWND]
    user32.GetWindowTextW.argtypes=[wintypes.HWND,wintypes.LPWSTR,ctypes.c_int]
    user32.GetClassNameW.argtypes=[wintypes.HWND,wintypes.LPWSTR,ctypes.c_int]
    windows=[]
    @enum_cb
    def collect(hwnd,_):
        owner=wintypes.DWORD()
        user32.GetWindowThreadProcessId(hwnd,ctypes.byref(owner))
        if owner.value==pid:
            title=ctypes.create_unicode_buffer(512); classname=ctypes.create_unicode_buffer(256)
            user32.GetWindowTextW(hwnd,title,512); user32.GetClassNameW(hwnd,classname,256)
            windows.append({"visible":bool(user32.IsWindowVisible(hwnd)),"title":title.value,"class":classname.value})
        return True
    user32.EnumWindows(collect,0)
    print("Fixture host window handles:",windows,flush=True)
    assert not [window for window in windows if window["visible"] and (window["title"] or "WebView" in window["class"])],windows
    descendants=subprocess.run(["powershell","-NoProfile","-Command",
        f"Get-CimInstance Win32_Process -Filter 'ParentProcessId={pid}' | Select-Object -ExpandProperty Name"],
        capture_output=True,encoding="utf-8",errors="replace",timeout=15,creationflags=CREATE_NO_WINDOW)
    assert "msedgewebview2" not in descendants.stdout.lower(),descendants.stdout
    sockets=subprocess.run(["netstat","-ano"],capture_output=True,encoding="utf-8",errors="replace",
                           timeout=15,creationflags=CREATE_NO_WINDOW)
    listeners=[line for line in sockets.stdout.splitlines() if line.strip().startswith("TCP") and "LISTENING" in line
               and line.strip().split()[-1]==str(pid)]
    if test_web:
        assert any(f"127.0.0.1:{web_port}" in line for line in listeners),listeners
        with opener.open(origin+"/",timeout=5) as page:
            assert page.status==200 and "text/html" in page.headers["Content-Type"]
        try:
            opener.open(origin+"/api/mono/runtime",timeout=5)
            raise AssertionError("Unauthenticated Web session unexpectedly granted access")
        except urllib.error.HTTPError as denied:
            assert denied.code==403,denied.code
    else:
        assert not listeners,listeners
    songs=call("songs","list")
    assert isinstance(songs,(list,dict)),songs
    again=call("start","--profile","all")
    assert again["pid"]==pid and again["profile"]=="offline",again
    assert call("status")["pid"]==pid
    local_plugins={package["manifest"]["id"] for package in call("plugins","list")}
    assert "mono.ipc-server" in local_plugins and "mono.cli-transport" not in local_plugins,local_plugins
    if "--direct-remote" in sys.argv:
        import wave
        assert remote("mono.library-host-service","list")==[]
        denied=raw("services.call",{"serviceId":"mono.library-host-service","method":"deleteLocalTrack","params":{"trackId":999999}})
        assert denied["Err"]["code"]=="PERMISSION_DENIED",denied
        spoof=raw("services.call",{"pluginId":"mono.playback","serviceId":"mono.playback-host-service","method":"pause","params":{}})
        assert spoof["Err"]["code"]=="INVALID_ARGUMENT",spoof
        obsolete=raw("pause",{})
        assert obsolete["Err"]["code"]=="NOT_FOUND",obsolete
        music=fixture/"fixture-music";music.mkdir()
        for title in ("Fixture silence A","Fixture silence B","Fixture silence C"):
            with wave.open(str(music/(title+".wav")),"wb") as f:
                f.setnchannels(1);f.setsampwidth(2);f.setframerate(8000);f.writeframes(bytes(2*8000*30))
        (music/"Fixture silence A.lrc").write_text("[00:01.00]Synthetic test line",encoding="utf-8")
        call("library","add-folder",str(music))
        assert call("library","scan")["outcome"]["status"]=="completed"
        tracks=call("songs","list");assert len(tracks)==3,tracks
        ids={track["title"]:str(track["id"]) for track in tracks}
        a,b,c=map(ids.get,("Fixture silence A","Fixture silence B","Fixture silence C"))
        assert all((a,b,c)),tracks
        assert call("songs","show",a)["title"]=="Fixture silence A"
        assert len(call("songs","search","Fixture silence"))==3
        call("playlists","create","Fixture playlist")
        playlists=call("playlists","list")
        playlist=next(item for item in playlists if item["name"]=="Fixture playlist")["id"]
        call("playlists","add",playlist,"--song",a)
        call("playlists","add",playlist,"--song",b)
        playlist_tracks=call("playlists","show",playlist)["tracks"];assert len(playlist_tracks)==2
        from_position=next(i+1 for i,track in enumerate(playlist_tracks) if str(track["id"])==a)
        call("favorites","add",a)
        favorites=call("favorites","list");assert favorites,favorites
        call("favorites","remove",a)
        call("play","--playlist",playlist,"--from",str(from_position))
        deadline=time.monotonic()+5
        while not call("status")["playback"]["isPlaying"]:
            assert time.monotonic()<deadline;time.sleep(.1)
        assert call("now")["title"]=="Fixture silence A"
        lyrics=call("lyrics");assert lyrics["lines"][0]["text"]=="Synthetic test line",lyrics
        remote("mono.playback-host-service","pause")
        deadline=time.monotonic()+5
        while call("status")["playback"]["isPlaying"]:
            assert time.monotonic()<deadline;time.sleep(.1)
        call("resume")
        assert call("status")["pid"]==pid
        queue=call("queue","list");assert len(queue["sources"])==2 and all(isinstance(track,dict) for track in queue["tracks"]),queue
        queued=call("queue","add","--song",c);assert len(queued["sources"])==3
        moved=call("queue","move","3","2");assert moved["sources"][1]==queued["sources"][2],moved
        removed=call("queue","remove","2");assert len(removed["sources"])==2
        current_index=removed["currentIndex"];assert isinstance(current_index,int)
        call("queue","remove",str(current_index+1),ok=False) # active track protected
        cleared=call("queue","clear");assert len(cleared["sources"])==1,cleared
        call("playlists","remove",playlist,"--position","2")
        assert len(call("playlists","show",playlist)["tracks"])==1
        call("playlists","delete",playlist,"--yes")
        call("pause");assert call("status")["pid"]==pid
        print("MONO_DIRECT_REMOTE_FIXTURE_PASS: raw Remote pause, permission denial, identity spoof rejected, library scan/search, playlist/favorites, queue edits and local lyrics",flush=True)
    if test_toggle:
        import wave,base64,urllib.parse,uuid
        def native_generations():
            rows=[i for i in remote("mono.plugin-manager-host-service","listInstances") if i["hostOwned"] and i["state"]=="running"]
            generations={i["pluginId"]:i["instanceId"] for i in rows}
            assert len(generations)==len(rows),"duplicate running native providers"
            return generations
        original_providers=native_generations()
        assert "mono.playback-host-service" in original_providers
        assert "mono.js-runtime" not in original_providers
        silence=fixture/"host-toggle-silence.wav"
        with wave.open(str(silence),"wb") as f:
            f.setnchannels(1);f.setsampwidth(2);f.setframerate(8000);f.writeframes(bytes(2*8000*60))
        call("play","--file",str(silence))
        deadline=time.monotonic()+5
        while not call("status")["playback"]["isPlaying"]:
            assert time.monotonic()<deadline;time.sleep(.1)
        assert call("web","status")["enabled"] is False
        with socket.socket() as reserved:
            reserved.bind(("127.0.0.1",0));port=reserved.getsockname()[1]
        local=f"http://127.0.0.1:{port}"
        browser=urllib.request.build_opener(urllib.request.ProxyHandler({}))
        state=call("web","start","--port",str(port));assert state["enabled"] and state["port"]==port
        token=urllib.parse.parse_qs(urllib.parse.urlparse(state["entry"]).fragment)["mono-connect"][0]
        def post(path,data,headers={}):
            req=urllib.request.Request(local+path,data=json.dumps(data).encode(),method="POST",headers={"Content-Type":"application/json","Origin":local,**headers})
            with browser.open(req,timeout=10) as response:
                value=json.load(response);assert value["code"]==1,(path,value);return value["data"],response.headers
        with browser.open(local+"/",timeout=5) as page:assert page.status==200
        login,headers=post("/api/mono/auth/exchange",{"token":token})
        session={"Cookie":headers["Set-Cookie"].split(";",1)[0],"X-Mono-Csrf":login["csrf"]}
        page,_=post("/api/mono/page",{},session);session["X-Mono-Page"]=page["page"]
        with socket.create_connection(("127.0.0.1",port),timeout=5) as ws:
            key=base64.b64encode(os.urandom(16)).decode();upgrade=f"GET /api/mono/events?page={page['page']} HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nOrigin: {local}\r\nCookie: {session['Cookie']}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Key: {key}\r\n\r\n";ws.sendall(upgrade.encode());response=b""
            while b"\r\n\r\n" not in response:response+=ws.recv(1024)
            assert b" 101 " in response
            profiles,_=post("/api/mono/host/profile/list",{},session);assert "all" in profiles
            activations,_=post("/api/mono/host/bootstrap",{"scope":"application","profile":"all"},session);assert len(activations)>10
            mounted_providers=native_generations()
            assert not {"mono.window-desktop-service","mono.tray-desktop-service","mono.shortcut-desktop-service"}.intersection(mounted_providers)
            assert not {"mono.shortcuts","mono.desktop-lyrics","mono.window-controls-ui"}.intersection(a.get("pluginId") or a.get("manifest",{}).get("id") for a in activations)
            assert all(mounted_providers.get(plugin)==instance for plugin,instance in original_providers.items())
            assert "mono.js-runtime" in mounted_providers and "mono.settings-host-service" in mounted_providers
            print("MONO_NATIVE_ASSEMBLY_WEB_PASS: offline providers reused; profile-selected additions mounted once",flush=True)
            current=call("status");assert current["pid"]==pid and current["playback"]["isPlaying"],current
            assert call("web","stop")["enabled"] is False
        with socket.socket() as stopped:
            stopped.settimeout(1);assert stopped.connect_ex(("127.0.0.1",port))!=0
        assert call("status")["pid"]==pid and call("status")["playback"]["isPlaying"]
        again=call("web","start","--port",str(port));assert again["enabled"]
        assert call("web","stop")["enabled"] is False
        print("MONO_WEB_TOGGLE_FIXTURE_PASS: authenticated WebSocket, browser bootstrap, same-PID playback, release/restart Web port",flush=True)
    assert call("stop")["running"] is False
    assert call("status")["running"] is False
    if test_web:
        with socket.socket() as stopped:
            stopped.settimeout(1)
            assert stopped.connect_ex(("127.0.0.1",web_port))!=0,"Web listener survived host stop"
    passed=True
    print(f"MONO_HEADLESS_FIXTURE_PASS pid={pid}: empty library, same-PID repeated start, no window, "+("opt-in Web responds and requires authentication, port released" if test_web else "no TCP listener")+", clean stop")
finally:
    if not passed:
        try:
            if call("status")["running"]:
                call("stop")
        except Exception as error:
            print("Fixture cleanup warning:",error)
        print("Fixture retained for diagnosis:",fixture)
        log=data/"mono-cli.log"
        if log.is_file():
            print(log.read_text(encoding="utf-8",errors="replace")[-5000:])
    else:
        # Remove only this newly created isolated fixture after the host has stopped.
        for _ in range(20):
            try:
                shutil.rmtree(fixture)
                break
            except PermissionError:
                time.sleep(0.15)
        else:
            print("Stopped fixture retained:",fixture)
