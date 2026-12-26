"""Actual Host JS worker HTTP duration/cancellation tests; synthetic loopback only."""
import importlib.util, json, pathlib, sys, threading, time, socket, select
from http.server import ThreadingHTTPServer, BaseHTTPRequestHandler
from urllib.parse import urlsplit
spec=importlib.util.spec_from_file_location("worker_tests", pathlib.Path(__file__).with_name("test-host-js-http-worker.py"))
h=importlib.util.module_from_spec(spec);spec.loader.exec_module(h)
events={}; lock=threading.Lock()
class Adapter(BaseHTTPRequestHandler):
    protocol_version="HTTP/1.1"
    def log_message(self,*args):pass
    def do_GET(self):
        path=urlsplit(self.path).path
        started=time.monotonic()
        with lock:events[path]=["start",started,None]
        def finish(value):
            with lock:events[path]=[value,started,time.monotonic()]
        delay={"/default":12,"/raw":12,"/abort":12,"/disconnect":12,"/explicit":6.3,"/redirect":3.4,"/redirect-end":3.4,"/short":4}.get(path,0)
        while time.monotonic()-started<delay:
            if select.select([self.connection],[],[],.05)[0]:
                try:
                    if not self.connection.recv(1,socket.MSG_PEEK):finish("cancelled");return
                except OSError:finish("cancelled");return
        try:
            if path=="/redirect":
                self.send_response(302);self.send_header("Location","/redirect-end");body=b""
            else:self.send_response(200);body=b"fixture"
            self.send_header("Content-Length",str(len(body)));self.end_headers();self.wfile.write(body)
            finish("finished")
        except OSError:finish("cancelled")
server=ThreadingHTTPServer(("127.0.0.1",0),Adapter)
threading.Thread(target=server.serve_forever,daemon=True).start()
origin="http://127.0.0.1:"+str(server.server_port)
source=r"""
let info;
const upstream=UPSTREAM;
export async function onStart(){info=await http.listen({host:'127.0.0.1',port:0});}
export function connection(){return info;}
export function openMedia(){return null;}
export async function probe({path,timeout,abort,raw}){
 const at=performance.now(),controller=new AbortController();
 if(abort)setTimeout(()=>controller.abort(),abort);
 try{
  let status;
  if(raw){status=JSON.parse(await httpRequest(upstream+path,JSON.stringify({method:'GET',...(timeout?{timeout_ms:timeout}:{})}))).status;}
  else { const response=await fetch(upstream+path,{headers:timeout?{'X-Fetch-Timeout-Ms':String(timeout)}:{},signal:controller.signal});status=response.status; }
  return {status,elapsed:Math.round(performance.now()-at)};
 }catch(error){return {code:error.code,name:error.name,elapsed:Math.round(performance.now()-at)};}
}
export async function handleControl({path,signal}){
 if(path==='/api/disconnect') {
   try{await fetch(upstream+'/disconnect',{signal});}catch(e){}
 }
 return {status:200,body:'{}'};
}
""".replace("UPSTREAM",json.dumps(origin))
w=h.Worker(pathlib.Path(sys.argv[1]).resolve(),source,["connection","probe","handleControl","openMedia"],lambda m,p:None)
def wait_event(path,value,limit=2):
    end=time.monotonic()+limit
    while time.monotonic()<end:
        with lock:
            v=events.get(path)
            if v and v[0]==value:return v
        time.sleep(.02)
    raise AssertionError((path,value,events.get(path)))
try:
    for path,opts,low,high,key,expected in [
      ("/default",{},5700,6600,"code","TIMEOUT"),
      ("/raw",{"raw":True},5700,6600,"code","TIMEOUT"),
      ("/short",{"timeout":300},220,1000,"code","TIMEOUT"),
      ("/abort",{"abort":180},100,900,"code","CANCELLED"),
      ("/explicit",{"timeout":8000},6100,7800,"status",200),
      ("/redirect",{},5700,6600,"code","TIMEOUT")
    ]:
      result=w.call("probe",{"path":path,**opts})
      print(path,result,flush=True)
      assert result[key]==expected and low<=result["elapsed"]<=high,result
      if expected in ("TIMEOUT","CANCELLED"):wait_event("/redirect-end" if path=="/redirect" else path,"cancelled")
    info=w.call("connection",{});u=urlsplit(info["controlOrigin"])
    peer=socket.create_connection((u.hostname,u.port))
    peer.sendall(f"GET /api/disconnect HTTP/1.1\r\nHost: {u.netloc}\r\nAuthorization: Bearer {info['controlToken']}\r\nConnection: close\r\n\r\n".encode())
    wait_event("/disconnect","start")
    peer.shutdown(socket.SHUT_RDWR);peer.close()
    ev=wait_event("/disconnect","cancelled",2)
    print("inbound disconnect native cancelled ms",round((ev[2]-ev[1])*1000),flush=True)
    with h.request(info["controlOrigin"]+"/api/config",headers={"Authorization":"Bearer "+info["controlToken"]}) as reply:assert reply.status==200
    print("HOST_HTTP_DEADLINE_CANCEL_REDIRECT_PASS",flush=True)
finally:
    w.close();server.shutdown()
