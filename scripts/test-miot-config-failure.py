"""Exercise the exact installed-format package via an isolated QuickJS worker.
No account, speaker, production database, or real media is used.
Usage: python scripts/test-miot-config-failure.py <worker.exe> <package.mono-plugin>
"""
import importlib.util
import json
import sys
import time
import zipfile
from pathlib import Path

spec=importlib.util.spec_from_file_location("worker_tests",Path(__file__).with_name("test-host-js-http-worker.py"))
h=importlib.util.module_from_spec(spec)
spec.loader.exec_module(h)
with zipfile.ZipFile(sys.argv[2]) as z:
    entry=z.read("entry.mjs").decode()
records={}
log_calls=[]
reject=False
methods={"mono.library-host-service":["list"],"mono.favorite-host-service":["favorites","addFavorite","removeFavorite"],"mono.playlist-host-service":["playlists","editPlaylistTracks"],"mono.music-source-host-service":["listSources","search","qualities","resolveMusic"]}
def host(method,p):
    if method=="storage.kv.get": return {"value":records.get((p["collection"],p["key"]))}
    if method=="storage.kv.set":
        if reject and p["key"]=="config": raise RuntimeError("test storage quota")
        records[p["collection"],p["key"]]=p["value"]; return None
    if method=="services.resolve": return {"handle":p["serviceId"],"methods":{m:{} for m in methods[p["serviceId"]]}}
    if method=="services.release": return None
    if method=="services.call":
        if p["method"]=="write" and p.get("serviceId")=="mono.log-host-service":
            log_calls.append(p["params"]); return True
        if p["method"]=="favorites": return {"items":[]}
        if p["method"] in ("list","playlists","listSources"): return []
    raise RuntimeError("unexpected request: "+method)
w=h.Worker(Path(sys.argv[1]).resolve(),entry,["connection","handleControl","openMedia"],host)
try:
    info=w.call("connection",{}); hdr={"Authorization":"Bearer "+info["token"],"Content-Type":"application/json"}
    def save(value):
        with h.request(info["origin"]+"/api/config",method="POST",headers=hdr,data=json.dumps({"force_mp3":value}).encode()) as response:
            return response.status,json.load(response)
    def read():
        with h.request(info["origin"]+"/api/config",headers=hdr) as r: return json.load(r)["data"]
    status,data=save(True)
    assert status==200 and data["success"] is True and read()["force_mp3"] is True
    print("CONFIG_SAVE_SUCCESS_PASS")
    reject=True
    status,data=save(False)
    assert status==500 and "test storage quota" in data["error"]
    assert read()["force_mp3"] is True, "failed write must not mutate confirmed backend cache"
    print("CONFIG_SAVE_ROLLBACK_PASS")
    for _ in range(30):
        if any("save-failed" in x["text"] and "storage-quota" in x["text"] for x in log_calls): break
        time.sleep(.02)
    assert any(x["level"]=="error" and "save-failed" in x["text"] and "storage-quota" in x["text"] for x in log_calls), "actual worker must call mono.log-host-service.write"
    assert not any("save-failed" in s for s in w.errors), "plugin must not emit via raw stderr bridge"
    print("ACTUAL_PUBLIC_LOG_SERVICE_PASS")
finally:
    w.close()
