"""Cold-start playback readiness against the actual packaged QuickJS business code.
Only Xiaomi HTTP responses and Mono host data are mocked; no network or real audio.
Usage: python scripts/test-miot-initialization.py <mono-player.exe> <package.mono-plugin>
"""
import importlib.util
import json
import sys
import time
import zipfile
from pathlib import Path

spec = importlib.util.spec_from_file_location("worker_tests", Path(__file__).with_name("test-host-js-http-worker.py"))
h = importlib.util.module_from_spec(spec)
spec.loader.exec_module(h)
with zipfile.ZipFile(sys.argv[2]) as z:
    entry = z.read("entry.mjs").decode()
# The production entry uses the global fetch implementation. Replace only this
# external boundary. Hold the first device-list response until the test releases it.
fixture = r"""
let fixtureRelease;
const fixtureGate = new Promise(resolve => { fixtureRelease = resolve; });
let fixtureDeviceRequests = 0, fixtureCommands = 0;
globalThis.fetch = async (input, options = {}) => {
  const url = new URL(input);
  if (url.origin !== 'https://api2.mina.mi.com') throw Error('Unexpected fixture request: ' + url.origin);
  let status = 200, result;
  if (url.pathname === '/admin/v2/device_list') {
    fixtureDeviceRequests++;
    const cookie = options.headers?.Cookie || '';
    if (cookie.includes('serviceToken=fixture-valid')) {
      await fixtureGate;
      result = {code: 0, data: [{deviceID: 'test-speaker', name: 'Fixture', hardware: 'fixture', presence: 'online'}]};
    } else { status = 401; result = {code: 401}; }
  } else if (url.pathname === '/remote/ubus') {
    fixtureCommands++;
    result = {code: 0, data: {code: 0}};
  } else throw Error('Unexpected fixture API: ' + url.pathname);
  return {ok: status === 200, status, statusText: '', headers: {}, text: async () => JSON.stringify(result)};
};
export function fixtureState(){return {deviceRequests: fixtureDeviceRequests, commands: fixtureCommands};}
export function fixtureComplete(){fixtureRelease();return null;}
"""
expiry = int((time.time() + 7*86400)*1000)
def account(aid, token):
    return {"id":aid,"account":aid,"user_id":aid,"password":"","pass_token":"",
            "auth_type":"token","login_method":"token","services":{"micoapi":{"service_token":token,"ssecurity":"","expires_at":expiry}},
            "devices":[{"device_id":"test-speaker","device_name":"Fixture","hardware":"fixture","managed":True,"volume":20,"playlist_id":0}],
            "last_selected_device_id":"test-speaker"}
records = {("miot-quickjs","accounts"): [account("valid","fixture-valid"),account("invalid","fixture-invalid")],
           ("miot-quickjs","config"): {"server_host":"http://192.168.123.1:17843","server_host_mode":"manual"},
           ("miot-quickjs","mono_media_port"): 0}
calls = []
methods = {"mono.library-host-service":["list"],"mono.favorite-host-service":["favorites","addFavorite","removeFavorite"],"mono.playlist-host-service":["playlists","editPlaylistTracks"],"mono.music-source-host-service":["listSources","search","qualities","resolveMusic"]}
def host(method, p):
    calls.append((method, p.get("method")))
    if method == "storage.kv.get": return {"value": records.get((p["collection"],p["key"]))}
    if method == "storage.kv.set": records[p["collection"],p["key"]] = p["value"]; return None
    if method == "services.resolve": return {"handle": p["serviceId"], "methods": {m:{} for m in methods[p["serviceId"]]}}
    if method == "services.release": return None
    if method == "services.call":
        if p["method"] == "write" and p.get("serviceId") == "mono.log-host-service": return True
        if p["method"] == "favorites": return {"items":[]}
        if p["method"] in ("list","playlists","listSources"): return []
    raise AssertionError("Unexpected fixture host request: " + method)
w = h.Worker(Path(sys.argv[1]).resolve(),fixture+"\n"+entry,["connection","handleControl","openMedia","fixtureState","fixtureComplete"],host)
try:
    info = w.call("connection",{})
    headers = {"Authorization":"Bearer "+info["token"],"Content-Type":"application/json"}
    def post(path, account="valid", **payload):
        body = {"account_id":account,"device_id":"test-speaker",**payload}
        with h.request(info["origin"]+"/api"+path,method="POST",headers=headers,data=json.dumps(body).encode()) as r: return json.load(r)
    def status(account):
        with h.request(info["origin"]+"/api/auth/status?account_id="+account,headers=headers) as r: return json.load(r)["data"][0]
    for _ in range(100):
        if w.call("fixtureState",{})["deviceRequests"] == 1: break
        time.sleep(.02)
    assert w.call("fixtureState",{}) == {"deviceRequests":1,"commands":0}
    pending = "\u8bbe\u5907\u672a\u521d\u59cb\u5316\u5b8c\u6210\uff0c\u8bf7\u7a0d\u7b49\u51e0\u79d2"
    unavailable = "\u8bbe\u5907\u8fde\u63a5\u4e0d\u53ef\u7528\uff0c\u8bf7\u68c0\u67e5\u5c0f\u7c73\u8d26\u53f7\u767b\u5f55\u72b6\u6001"
    for path, data in [("/player/play", {"playlist_id":1}), ("/player/toggle",{}), ("/player/next",{}), ("/player/previous",{}), ("/player/seek",{"position":30}), ("/player/speed",{"speed":1.5}), ("/mina/play-url",{"url":"http://fixture.invalid/silence.wav"}), ("/mina/resume",{})]:
        response = post(path, **data)
        assert response == {"success":False,"error":pending}, (path,response)
    assert post("/player/toggle",account="invalid")["error"] == pending, "the second queued account is still initializing"
    assert post("/player/toggle",account="missing")["error"] == unavailable
    assert w.call("fixtureState",{}) == {"deviceRequests":1,"commands":0}, "no duplicate validation or playback commands"
    assert not any(method.startswith("media.") or remote=="prepareStream" for method,remote in calls), "no premature media preparation"
    print("MIOT_COLD_START_PLAYBACK_REJECTED_BEFORE_MEDIA_PASS")
    w.call("fixtureComplete",{})
    for _ in range(100):
        if status("valid")["logged_in"] and w.call("fixtureState",{})["deviceRequests"] == 2:
            result=post("/player/toggle",account="invalid")
            if result["error"] == unavailable: break
        time.sleep(.02)
    else: raise AssertionError("restoration did not resolve")
    assert w.call("fixtureState",{})["commands"] == 0, "rejected user commands are never silently replayed"
    result = post("/mina/resume")
    assert result["success"] is True, result
    assert w.call("fixtureState",{}) == {"deviceRequests":2,"commands":1}, "next manual click executes exactly once"
    print("MIOT_MANUAL_RETRY_READY_AND_FAILED_AUTH_DISTINCT_PASS")
finally:
    w.close()
