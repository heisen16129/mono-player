"""Actual isolated QuickJS HTTP worker + existing MCP SDK. Mock Mono only."""
import importlib.util, json, socket, sys, threading, time
from pathlib import Path
spec=importlib.util.spec_from_file_location("worker_tests",Path(__file__).with_name("test-host-js-http-worker.py"))
module=importlib.util.module_from_spec(spec); spec.loader.exec_module(module)
Worker,check,request=module.Worker,module.check,module.request
PROVIDER={"pluginId":"mono.library-host-service","instanceId":"instance","revision":"test-revision"}
SERVICE="mono.library-host-service"
IN={"type":"object","properties":{},"additionalProperties":False}
OUT={"type":"object","properties":{"tracks":{"type":"array","items":{"type":"object"}}},"required":["tracks"],"additionalProperties":False}
TOOL={"kind":"tools","serviceId":SERVICE,"provider":PROVIDER,"version":"1.0.0","entry":{"name":SERVICE+"__list","method":"list","description":"Read fixture tracks"},"inputSchema":IN,"outputSchema":OUT}
RESOURCE={"kind":"resources","serviceId":SERVICE,"provider":PROVIDER,"version":"1.0.0","entry":{"uri":"mono-mcp://"+SERVICE+"/tracks","name":"Tracks","method":"list","description":"Read fixture","params":{},"mimeType":"application/json"},"inputSchema":IN,"outputSchema":OUT}
SLOW={"kind":"tools","serviceId":SERVICE,"provider":PROVIDER,"version":"1.0.0","entry":{"name":SERVICE+"__slow","method":"slow","description":"Wait for cancellation in fixture"},"inputSchema":IN,"outputSchema":OUT}
TRACKS={"tracks":[{"id":1,"title":"Fixture"}]}
EXTENSION="org.mono.mcp"
def contribution(item):
    entry=item["entry"];method=entry["method"]
    if item["kind"]=="tools":
        name=entry["name"].removeprefix(SERVICE+"__")
        meta={"kind":"tool","name":name,"description":entry["description"]}
        identifier="tool."+name
    else:
        path=entry["uri"].removeprefix("mono-mcp://"+SERVICE+"/")
        meta={"kind":"resource","path":path,**{key:entry[key] for key in ("name","description","mimeType","params")}}
        identifier="resource."+path
    return {"extension":EXTENSION,"id":identifier,"method":method,"metadata":meta,**{key:item[key] for key in ("serviceId","provider","version","inputSchema","outputSchema")}}
# Malformed or unrelated extension data must not leak into MCP; ambiguous
# duplicate names are not allowed to select a different method.
INVALID=[{**contribution(TOOL),"extension":"org.example.unrelated"},
 {**contribution(TOOL),"id":"tool.invalid","metadata":{"kind":"tool","name":"invalid","description":"Bad schema"},"inputSchema":{"type":"string"}},
 {**contribution(RESOURCE),"id":"resource.bad","metadata":{**contribution(RESOURCE)["metadata"],"path":"bad","params":{"unexpected":True}}},
 {**contribution(TOOL),"id":"tool.duplicateA","metadata":{"kind":"tool","name":"ambiguous","description":"Duplicate"}},
 {**contribution(SLOW),"id":"tool.duplicateB","metadata":{"kind":"tool","name":"ambiguous","description":"Duplicate"}}]
CURSOR=EXTENSION+"!"+SERVICE+"!resource.tracks"
def free_port():
    with socket.socket() as s:
        s.bind(("127.0.0.1",0));return s.getsockname()[1]

class Host:
    def __init__(self,token,timeout=5000):
        self.port=free_port();self.token=token;self.timeout=timeout;self.calls=[];self.cancelled=threading.Event();self.call_started=threading.Event();self.slow_id=None
    def __call__(self,method,input):
        options=input.get("__monoHostOptions",{})
        params=input.get("params",{}) if "__monoHostOptions" in input else input
        if method=="config.get": return {"value":{"port":self.port,"requestTimeoutMs":self.timeout,"accessToken":self.token}}
        if method=="services.catalog":
            assert params["extension"]==EXTENSION
            if params["after"] is None:return {"items":[contribution(TOOL),contribution(RESOURCE)],"nextCursor":CURSOR}
            assert params["after"]==CURSOR
            return {"items":[contribution(SLOW),*INVALID],"nextCursor":None}
        if method=="services.call":
            assert params["serviceId"]==SERVICE and params["expectedProvider"]==PROVIDER and params["params"]=={}
            self.calls.append(params["method"])
            if params["method"]=="list": return TRACKS
            if params["method"]=="slow":
                self.slow_id=options["requestId"];self.call_started.set()
                self.cancelled.wait(5);raise RuntimeError("cancelled mock call")
        if method=="services.cancel":
            if params["requestId"]==self.slow_id:self.cancelled.set()
            return None
        raise AssertionError(method)

class Client:
    def __init__(self,endpoint,token):
        self.endpoint=endpoint;self.serial=0
        self.headers={"Accept":"application/json, text/event-stream","Content-Type":"application/json"}
        if token:self.headers["Authorization"]="Bearer "+token
    def rpc(self,method,params,endpoint=None):
        self.serial+=1;rid=self.serial
        data=json.dumps({"jsonrpc":"2.0","id":rid,"method":method,"params":params}).encode()
        with request(endpoint or self.endpoint,method="POST",headers=self.headers,data=data) as res:
            raw=res.read().decode()
            if res.status!=200:raise AssertionError(f"{method} HTTP {res.status}: {raw}")
            if res.headers.get("content-type","").startswith("text/event-stream"):
                messages=[json.loads(line[6:]) for line in raw.splitlines() if line.startswith("data: ") and line[6:].strip()]
                message=next((message for message in messages if message.get("id")==rid),None)
                if message is None:raise AssertionError(f"Missing result in {raw}")
            else: message=json.loads(raw)
            if "error" in message:raise AssertionError(str(message))
            return message["result"],res.headers.get("content-type","")
    def init(self,endpoint=None):
        result,content=self.rpc("initialize",{"protocolVersion":"2025-11-25","capabilities":{},"clientInfo":{"name":"mono-fixture","version":"1"}},endpoint)
        assert result["serverInfo"]["version"]=="1.0.3";self.headers["MCP-Protocol-Version"]=result["protocolVersion"]
        return content

def run(binary,entry,token):
    host=Host(token)
    worker=Worker(binary,entry,["connection","status","capabilities","handleHttp","readHttp","cancelHttp"],host,media_allowed=False)
    try:
        conn=worker.call("connection",{})
        check(conn["endpoint"]==f"http://127.0.0.1:{host.port}/mcp","configured MCP port preserved")
        check(worker.call("status",{})["pid"]==worker.process.pid,"status reports real QuickJS PID")
        check(worker.call("capabilities",{})==[TOOL,RESOURCE,SLOW],"existing catalog exposed to settings")
        client=Client(conn["endpoint"],token)
        if token:
            with request(conn["endpoint"],"POST",headers={"Content-Type":"application/json"},data=b"{}") as res:
                check(res.status==401,"configured token required")
        with request(conn["endpoint"],"POST",headers={**client.headers,"Origin":"https://example.invalid"},data=b"{}") as res:
            check(res.status==403,"browser Origin rejected")
        with request(conn["endpoint"],"POST",headers={**client.headers,"Host":"example.invalid"},data=b"{}") as res:
            check(res.status==403,"unrecognized Host rejected")
        content=client.init()
        check("event-stream" in content or "json" in content,"MCP SDK initialize")
        result,_=client.rpc("tools/list",{})
        check([item["name"] for item in result["tools"]]==[TOOL["entry"]["name"],SLOW["entry"]["name"]],"tools/list uses generic catalog, filters invalid and ambiguous metadata")
        result,_=client.rpc("tools/call",{"name":TOOL["entry"]["name"],"arguments":{}})
        check(result["structuredContent"]==TRACKS and host.calls==["list"],"tools/call uses correct provider through existing host call")
        result,_=client.rpc("resources/list",{})
        check([item["uri"] for item in result["resources"]]==[RESOURCE["entry"]["uri"]],"resources/list validates bound params")
        result,_=client.rpc("resources/read",{"uri":RESOURCE["entry"]["uri"]})
        check(json.loads(result["contents"][0]["text"])==TRACKS,"resources/read")
        if conn["lanEndpoints"]:
            lan=Client(conn["lanEndpoints"][0],token)
            lan.init()
            result,_=lan.rpc("tools/list",{})
            check(result["tools"][0]["name"]==TOOL["entry"]["name"],"actual local LAN endpoint MCP handshake/list "+("with token" if token else "without token by config"))
        else: print("No eligible LAN interface available",flush=True)
    finally:
        worker.close()

def cancel_test(binary,entry):
    host=Host("",1000)
    worker=Worker(binary,entry,["connection","status","capabilities","handleHttp","readHttp","cancelHttp"],host,media_allowed=False)
    try:
        client=Client(worker.call("connection",{})["endpoint"],"")
        client.init()
        payload=json.dumps({"jsonrpc":"2.0","id":99,"method":"tools/call","params":{"name":SLOW["entry"]["name"],"arguments":{}}}).encode()
        try:
            with request(client.endpoint,"POST",headers=client.headers,data=payload) as response:response.read()
        except (OSError,Exception): pass
        check(host.call_started.wait(2),"slow mock call started")
        check(host.cancelled.wait(5),"HTTP timeout/disconnect propagates exact services.cancel request ID")
    finally:worker.close()

if __name__=="__main__":
    binary=Path(sys.argv[1]).resolve()
    entry=Path(sys.argv[2]).read_text(encoding="utf-8")
    run(binary,entry,"fixture_token_"+"x"*32)
    run(binary,entry,"")
    cancel_test(binary,entry)
    print("MCP_QUICKJS_HTTP_PASS",flush=True)
