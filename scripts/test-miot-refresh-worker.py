"""Check refresh against an actual packaged MiOT QuickJS HTTP worker.
Uses synthetic catalogue records only, never the production library.
"""
import importlib.util
import json
import sys
import zipfile
from pathlib import Path

spec=importlib.util.spec_from_file_location("worker_tests",Path(__file__).with_name("test-host-js-http-worker.py"))
h=importlib.util.module_from_spec(spec);spec.loader.exec_module(h)
with zipfile.ZipFile(sys.argv[2]) as z:
    entry=z.read("entry.mjs").decode()
records={}
calls={"list":0,"favorites":0,"playlists":0}
a={"id":7,"title":"fixture A","artist":["fixture"],"album":"","duration":3}
b={"id":8,"title":"fixture B","artist":["fixture"],"album":"","duration":4}
tracks=[a];favorites=[];playlists=[{"id":"custom","name":"fixture list","tracks":[a]}]
methods={"mono.library-host-service":["list"],"mono.favorite-host-service":["favorites","addFavorite","removeFavorite"],"mono.playlist-host-service":["playlists","editPlaylistTracks"],"mono.music-source-host-service":["listSources","search","qualities","resolveMusic"]}
def host(method,p):
    if method=="storage.kv.get": return {"value":records.get((p["collection"],p["key"]))}
    if method=="storage.kv.set":
        records[p["collection"],p["key"]]=p["value"];return None
    if method=="services.resolve": return {"handle":p["serviceId"],"methods":{m:{} for m in methods[p["serviceId"]]}}
    if method=="services.release": return None
    if method=="services.call":
        name=p["method"]
        if name=="write" and p.get("serviceId")=="mono.log-host-service": return True
        if name in calls: calls[name]+=1
        if name=="list": return tracks
        if name=="favorites": return {"items":favorites}
        if name=="playlists": return playlists
        if name=="listSources": return []
    raise RuntimeError("unexpected host request: "+method)
w=h.Worker(Path(sys.argv[1]).resolve(),entry,["connection","handleControl","openMedia"],host)
try:
    info=w.call("connection",{})
    hdr={"Authorization":"Bearer "+info["token"]}
    def get(path):
        with h.request(info["origin"]+"/api"+path,headers=hdr) as response:
            data=json.load(response)
            assert response.status==200 and data["success"] is True,data
            return data["data"]
    original=get("/playlists")
    all_id=original[0]["id"]; fav_id=original[1]["id"]; custom_id=original[2]["id"]
    before=get(f"/playlists/{all_id}/songs")
    assert original[0]["song_count"]==1 and len(before)==1
    old_calls=calls.copy()
    # Immediately mutate mock host data while existing 1s snapshots are fresh.
    tracks=[a,b]; favorites=[{"id":"fav-8","track":b}]; playlists=[{"id":"custom","name":"fixture list","tracks":[b]}]
    refreshed=get("/playlists?refresh=1")
    assert refreshed[0]["id"]==all_id and refreshed[0]["song_count"]==2
    assert refreshed[1]["id"]==fav_id and refreshed[1]["song_count"]==1
    assert refreshed[2]["id"]==custom_id and refreshed[2]["song_count"]==1
    after=get(f"/playlists/{all_id}/songs")
    fav=get(f"/playlists/{fav_id}/songs")
    custom=get(f"/playlists/{custom_id}/songs")
    assert [x["title"] for x in after]==["fixture A","fixture B"]
    assert after[0]["id"]==before[0]["id"]
    assert [x["title"] for x in fav]==["fixture B"]==[x["title"] for x in custom]
    assert all(calls[k]==old_calls[k]+1 for k in old_calls),(calls,old_calls)
    print("MIOT_PACKAGED_WORKER_EXPLICIT_CURVE_REFRESH_PASS")
finally:
    w.close()
