"""Cross-process acceptance: isolated portable storage, generated silence, no user library.

--owner checks normal exit, forced termination of the test-only Desktop and
independently started CLI Host survival. --tray tests the actual native tray
notification; if Explorer cannot register an icon in the test session, use
--tray --tray-handler-fixture with the explicit Rust build feature
custom-protocol,tray-lifecycle-fixture. Rebuild the normal release afterward
with only custom-protocol. The normal application has no fixture driver.
"""
from pathlib import Path
import base64, csv, ctypes, hashlib, json, os, shutil, socket, struct, subprocess, sys, tempfile, time, urllib.request, urllib.error, urllib.parse, uuid, wave
repo=Path(__file__).resolve().parent.parent;tmp=(repo/".tmp").resolve();tmp.mkdir(exist_ok=True)
fixture=Path(tempfile.mkdtemp(prefix="mono-desktop-host-fixture-",dir=tmp)).resolve();assert fixture.parent==tmp
for name,path in {"mono-player.exe":"src/mono-desktop/target/release/mono-player.exe","mono-host.exe":"src/mono-host/target/release/mono-host.exe","mono-cli.exe":"src/mono-cli/target/release/mono-cli.exe"}.items():shutil.copy2(repo/path,fixture/name)
for directory in ("database","cache","webview"):(fixture/"data"/directory).mkdir(parents=True)
(fixture/"data/.mono-player-v1").touch()
# Saved Desktop configuration is independent of the shared Host settings.
old_binding={'id':'fixture-existing','shortcut':'Ctrl+Alt+F9','pluginId':'mono.playback-host-service','actionId':'pause','serviceId':'mono.playback-host-service','method':'pause','params':{},'enabled':False}
(fixture/'data/desktop-shortcuts.json').write_text(json.dumps({'enabled':False,'bindings':[old_binding]}),encoding='utf8')
silence=fixture/"Mono architecture silence.wav"
with wave.open(str(silence),"wb") as f:f.setnchannels(1);f.setsampwidth(2);f.setframerate(8000);f.writeframes(bytes(2*8000*120))
env=os.environ.copy();env.update(MONO_WEB_ENABLED="0",MONO_WEB_OPEN="0")
with socket.socket() as reserve:reserve.bind(("127.0.0.1",0));debug=reserve.getsockname()[1]
if '--tray-handler-fixture' in sys.argv:
 assert '--tray' in sys.argv
 env['MONO_TRAY_FIXTURE_DIR']=str(fixture)
else:env.pop('MONO_TRAY_FIXTURE_DIR',None)
env["WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS"]=f"--remote-debugging-address=127.0.0.1 --remote-debugging-port={debug} --remote-allow-origins=*"
no_window=getattr(subprocess,"CREATE_NO_WINDOW",0);opener=urllib.request.build_opener(urllib.request.ProxyHandler({}));desktop=None;passed=False

def cli(*args,ok=True):
 p=subprocess.run([str(fixture/"mono-cli.exe"),"--json",*args],cwd=fixture,env=env,capture_output=True,encoding="utf-8",errors="replace",timeout=45,creationflags=no_window)
 if ok:assert p.returncode==0,(args,p.returncode,p.stdout,p.stderr);return json.loads(p.stdout)
 assert p.returncode!=0,(args,p.stdout);return p

def eventually(check,seconds=30):
 end=time.monotonic()+seconds;last=None
 while time.monotonic()<end:
  try:
   last=check()
   if last:return last
  except (OSError,ValueError,urllib.error.URLError,KeyError,AssertionError) as e:last=str(e)
  time.sleep(.2)
 raise AssertionError(f"Condition timed out: {last}")

def start_desktop():
 global desktop
 log=open(fixture/"desktop.log","ab");desktop=subprocess.Popen([str(fixture/"mono-player.exe")],cwd=fixture,env=env,stdin=subprocess.DEVNULL,stdout=log,stderr=log,creationflags=no_window);log.close();return desktop

def receive_exact(sock,n):
 b=b""
 while len(b)<n:
  part=sock.recv(n-len(b))
  if not part:raise OSError("CDP closed")
  b+=part
 return b

def evaluate(url,expression):
 u=urllib.parse.urlparse(url);assert u.hostname in ("127.0.0.1","localhost");s=socket.create_connection((u.hostname,u.port),timeout=3)
 with s:
  key=base64.b64encode(os.urandom(16)).decode();req=f"GET {u.path} HTTP/1.1\r\nHost: {u.netloc}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Key: {key}\r\n\r\n";s.sendall(req.encode());head=b""
  while not head.endswith(b"\r\n\r\n"):head+=receive_exact(s,1)
  assert b" 101 " in head,head[:200]
  def send(payload,op=1):
   mask=os.urandom(4);length=len(payload);header=bytes([0x80|op,0x80|length]) if length<126 else bytes([0x80|op,0x80|126])+struct.pack('!H',length);s.sendall(header+mask+bytes(x^mask[i%4] for i,x in enumerate(payload)))
  send(json.dumps({"id":1,"method":"Runtime.evaluate","params":{"expression":expression,"returnByValue":True,"awaitPromise":True}}).encode())
  while True:
   a,b=receive_exact(s,2);length=b&127
   if length==126:length=struct.unpack('!H',receive_exact(s,2))[0]
   if length==127:length=struct.unpack('!Q',receive_exact(s,8))[0]
   assert length<4*1024*1024
   payload=receive_exact(s,length)
   if a&15==9:send(payload,10);continue
   if a&15==8:raise OSError("CDP closed")
   value=json.loads(payload)
   if value.get("id")==1:return value.get("result",{}).get("result",{}).get("value")

def main_page():
 with opener.open(f"http://127.0.0.1:{debug}/json/list",timeout=2) as f:pages=json.load(f)
 for page in pages:
  if page.get("type")=="page" and not any(part in page.get("url","") for part in ("?tray=","?desktopLyrics","devtools:")):
   return page.get("webSocketDebuggerUrl")
 return None

# Exercise the exact native shell notification which the Windows tray-icon
# crate handles on a right mouse-button release. Only the isolated desktop PID
# is targeted; no pointer is moved and no real user's tray icon is touched.
def test_lazy_tray(host_pid):
 from ctypes import wintypes
 user32=ctypes.WinDLL('user32',use_last_error=True)
 callback=ctypes.WINFUNCTYPE(wintypes.BOOL,wintypes.HWND,wintypes.LPARAM)
 user32.EnumWindows.argtypes=[callback,wintypes.LPARAM]
 user32.GetWindowThreadProcessId.argtypes=[wintypes.HWND,ctypes.POINTER(wintypes.DWORD)]
 user32.GetClassNameW.argtypes=[wintypes.HWND,wintypes.LPWSTR,ctypes.c_int]
 user32.IsWindowVisible.argtypes=[wintypes.HWND];user32.GetWindowRect.argtypes=[wintypes.HWND,ctypes.POINTER(wintypes.RECT)]
 user32.PostMessageW.argtypes=[wintypes.HWND,wintypes.UINT,wintypes.WPARAM,wintypes.LPARAM]
 user32.RegisterWindowMessageW.argtypes=[wintypes.LPCWSTR]
 class GUID(ctypes.Structure):_fields_=[('Data1',ctypes.c_uint32),('Data2',ctypes.c_uint16),('Data3',ctypes.c_uint16),('Data4',ctypes.c_uint8*8)]
 class Identifier(ctypes.Structure):_fields_=[('cbSize',wintypes.DWORD),('hWnd',wintypes.HWND),('uID',wintypes.UINT),('guidItem',GUID)]
 shell=ctypes.WinDLL('shell32',use_last_error=True)
 shell.Shell_NotifyIconGetRect.argtypes=[ctypes.POINTER(Identifier),ctypes.POINTER(wintypes.RECT)]
 shell.Shell_NotifyIconGetRect.restype=ctypes.c_long
 def icon_rect(hwnd):
  for i in range(16):
   identifier=Identifier(ctypes.sizeof(Identifier),hwnd,i,GUID());rect=wintypes.RECT()
   if shell.Shell_NotifyIconGetRect(ctypes.byref(identifier),ctypes.byref(rect))==0:return i,(rect.left,rect.top,rect.right,rect.bottom)
  return None
 def windows():
  result=[]
  @callback
  def inspect(hwnd,_):
   owner=wintypes.DWORD();user32.GetWindowThreadProcessId(hwnd,ctypes.byref(owner))
   if owner.value==desktop.pid:
    name=ctypes.create_unicode_buffer(256);user32.GetClassNameW(hwnd,name,256);rect=wintypes.RECT();user32.GetWindowRect(hwnd,ctypes.byref(rect))
    result.append((hwnd,name.value,bool(user32.IsWindowVisible(hwnd)),rect.right-rect.left,rect.bottom-rect.top))
   return True
  user32.EnumWindows(inspect,0);return result
 def tray_icon():return next((w[0] for w in windows() if w[1]=='tray_icon_app'),None)
 def visible_popup():return next((w for w in windows() if w[1]!='tray_icon_app' and w[2] and 90<=w[3]<=420 and 100<=w[4]<=900),None)
 def pages():
  with opener.open(f'http://127.0.0.1:{debug}/json/list',timeout=2) as f:return json.load(f)
 def tray_page():return next((page for page in pages() if page.get('type')=='page' and '?tray=1' in page.get('url','')),None)
 last_tray=None
 def tray_ready():
  nonlocal last_tray
  page=tray_page()
  if not page:return None
  value=evaluate(page['webSocketDebuggerUrl'],"({ready:!!document.querySelector('.tray-menu-shell'),currentTrack:document.body.innerText.includes('Mono architecture silence')})")
  if value!=last_tray:print('Tray page state',page.get('url'),value,'windows',windows(),flush=True);last_tray=value
  return page if value and value['ready'] and value['currentTrack'] else None
 def right_click():
  if '--tray-handler-fixture' in sys.argv:
   user32.AllowSetForegroundWindow(desktop.pid)
   (fixture/'open-tray.fixture').touch()
   return
  hwnd=eventually(tray_icon,10)
  rect=icon_rect(hwnd)
  if rect is None:
   user32.PostMessageW(hwnd,user32.RegisterWindowMessageW('TaskbarCreated'),0,0);time.sleep(1);rect=icon_rect(hwnd)
  print('Native tray icon',hwnd,'rect',rect,flush=True)
  assert rect is not None,'Explorer did not register this isolated tray icon; use handler-fixture build to test menu lifecycle' 
  # WM_USER_TRAYICON=6002; WM_RBUTTONUP=0x0205 (tray-icon 0.21.x).
  assert user32.PostMessageW(hwnd,6002,0,0x0205),ctypes.WinError(ctypes.get_last_error())
 def dismiss(page):
  assert evaluate(page['webSocketDebuggerUrl'],"(window.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape'})),true)") is True
  eventually(lambda:not visible_popup(),5)
 def renderer_memory():
  query=f"$p=Get-CimInstance Win32_Process -Filter \"Name='msedgewebview2.exe'\";$parents=@($p|Where-Object {{$_.ParentProcessId -eq {desktop.pid}}}|ForEach-Object {{$_.ProcessId}});$rows=@($p|Where-Object {{$_.ParentProcessId -in $parents -and $_.CommandLine -match '--type=renderer'}}|ForEach-Object {{$proc=Get-Process -Id $_.ProcessId -ErrorAction SilentlyContinue;if($proc){{[pscustomobject]@{{pid=$_.ProcessId;privateMiB=[math]::Round($proc.PrivateMemorySize64/1MB,1)}}}}}});ConvertTo-Json -Compress -InputObject $rows"
  result=subprocess.run(['powershell','-NoProfile','-Command',query],capture_output=True,encoding='utf8',errors='replace',timeout=15,creationflags=no_window)
  return json.loads(result.stdout) if result.returncode==0 and result.stdout.strip() else []
 time.sleep(1);print('Native startup windows',windows(),'tray target',bool(tray_page()),flush=True)
 assert tray_page() is None,'Startup must not allocate a tray WebView'
 if '--tray-handler-fixture' not in sys.argv:assert tray_icon(),'Native tray icon is not available in this session'
 baseline=renderer_memory();print('Tray lazy startup: only main page; renderer private memory',baseline,flush=True)
 right_click();first=eventually(tray_ready,15);eventually(visible_popup,5);opened=renderer_memory();print('Right-click handler opened real tray Client; renderers',opened,flush=True)
 items=evaluate(first['webSocketDebuggerUrl'],"({labels:[...document.querySelector('.tray-menu-shell').lastElementChild.querySelectorAll('button')].map(b=>b.innerText),height:window.innerHeight})")
 assert items['labels']==['设置','开启壁纸模式','退出'],items
 assert items['height']==370,items
 print('Declared tray actions visible with correct native Client height',items,flush=True)
 if '--window-ownership' in sys.argv:
  main=eventually(lambda:next(iter(running_instances('mono.playback')),None))
  tray=eventually(lambda:next(iter(running_instances('mono.tray-menu')),None))
  wrong=native_call(first['webSocketDebuggerUrl'],main,'mono.window-desktop-service','windowVisible',{});assert wrong and wrong['code']==5,wrong
  wrong=native_call(main_page(),tray,'mono.tray-desktop-service','action',{'action':'dismiss'});assert wrong and wrong['code']==5,wrong
  print('MONO_TRAY_WINDOW_OWNERSHIP_PASS: cross-window access denied',flush=True)

 def exercise_actions(page):
  correct=evaluate(page['webSocketDebuggerUrl'],"(()=>{const button=[...document.querySelectorAll('.tray-menu-action')].find(b=>b.innerText==='设置');if(!button)return false;button.click();return true})()");assert correct is True
  eventually(lambda:not visible_popup(),8)
  eventually(lambda:evaluate(main_page(),"!!document.querySelector('.settings-drawer-panel')"),15)
  print('Generic tray settings action opened existing main-view settings through Remote gateway',flush=True)
  test_native_shortcut_catalog()
  evaluate(main_page(),"(window.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape'})),true)")
 if '--tray-actions-only' in sys.argv:
  exercise_actions(first)
  print('MONO_TRAY_DECLARED_ACTIONS_PASS: real menu, actual settings action and shortcut binding',flush=True)
  return
 dismiss(first);hidden_at=time.monotonic();assert tray_page()['id']==first['id'],'Dismiss should retain warm page immediately'
 time.sleep(17);right_click();warm=eventually(tray_ready,10);eventually(visible_popup,5);assert warm['id']==first['id'],'Reopen before timeout should reuse same page';dismiss(warm)
 # The first timer would expire here. Reopening and dismissing must restart
 # the entire timeout, and an older timer must not evict this warm page.
 time.sleep(max(0,hidden_at+31-time.monotonic()));assert tray_page()['id']==first['id'],'Original idle period must not destroy reopened page'
 eventually(lambda:tray_page() is None,25);released=renderer_memory();print('Tray idle release: CDP target gone; renderers',released,flush=True)
 status=cli('status');assert status['running'] and status['pid']==host_pid and status['playback']['isPlaying'],'Tray release must not stop the shared Host or music'
 right_click();second=eventually(tray_ready,15);eventually(visible_popup,5);assert second['id']!=first['id'],'After release, right-click must create a fresh page and Host Client'
 exercise_actions(second)
 print('MONO_TRAY_LAZY_LIFECYCLE_PASS: '+('right-click handler fixture' if '--tray-handler-fixture' in sys.argv else 'native right-click')+', real menu, warm reuse, renewed timeout, release, fresh activation, playback uninterrupted',flush=True)

def local_call(service,method,params):
 sid=next(csv.reader(subprocess.check_output(['whoami','/user','/fo','csv','/nh'],creationflags=no_window).decode('utf8','replace').strip().splitlines()))[1]
 key=str((fixture/'data').resolve()).replace('/','\\').lower();pipe_name=r'\\.\pipe\mono-cli-v1-'+sid+'-'+hashlib.sha256(key.encode()).hexdigest()
 request_id=uuid.uuid4().hex;frame=json.dumps({'apiVersion':2,'requestId':request_id,'method':'services.call','params':{'serviceId':service,'method':method,'params':params}}).encode()
 with open(pipe_name,'r+b',buffering=0) as handle:
  handle.write(struct.pack('!I',len(frame))+frame)
  def read(n):
   data=b''
   while len(data)<n:
    part=handle.read(n-len(data));assert part;data+=part
   return data
  reply=json.loads(read(struct.unpack('!I',read(4))[0]));handle.write(b'\x01')
 assert reply['requestId']==request_id and 'Ok' in reply['result'],reply
 return reply['result']['Ok']

def test_shortcut_dialogs():
 # Inspect the actual four Vue modals in the native WebView, without modifying a binding.
 selected=evaluate(main_page(),"(()=>{const panel=document.querySelector('.settings-drawer-panel');const b=[...panel.querySelectorAll('button')].find(x=>['System','系统'].includes(x.innerText.trim()));if(!b)return false;b.click();return true})()")
 assert selected is True,selected
 eventually(lambda:evaluate(main_page(),"!!document.querySelector('.shortcut-controls .preview-trigger')"),10)
 evaluate(main_page(),"(document.querySelector('.shortcut-controls .preview-trigger').click(),true)")
 eventually(lambda:evaluate(main_page(),"!!document.querySelector('.key[data-key=\"→\"]')"),10)
 evaluate(main_page(),"(document.querySelector('.key[data-key=\"→\"]').dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true})),true)")
 eventually(lambda:evaluate(main_page(),"document.querySelectorAll('#key-launcher-editor .trigger-tile>button:first-child').length===4"),8)
 for index in range(4):
  assert evaluate(main_page(),f"(document.querySelectorAll('#key-launcher-editor .trigger-tile>button:first-child')[{index}].dispatchEvent(new MouseEvent('contextmenu',{{bubbles:true,cancelable:true}})),true)") is True
  eventually(lambda:evaluate(main_page(),"!!document.querySelector('.trigger-editor')"),8)
  state=evaluate(main_page(),"(()=>{const editor=document.querySelector('.trigger-editor');const dialog=editor.closest('[role=dialog]');const labels=[...dialog.querySelectorAll('.global-shortcut-preview')];return labels.map(l=>({text:l.innerText.trim(),disabled:l.querySelector('input').disabled}))})()")
  assert state and state[0]['text'] in ['Global shortcut','全局快捷键'],state
  assert len(state)==(2 if index==2 else 1),state
  if index==2:assert state[1]['text'] in ['Repeat while held','持续触发'],state
  if index!=3:
   evaluate(main_page(),"(document.querySelector('.trigger-editor .combo-capture').dispatchEvent(new KeyboardEvent('keydown',{key:'Control',ctrlKey:true,bubbles:true,cancelable:true})),true)")
  assert evaluate(main_page(),"!document.querySelector('.trigger-editor').closest('[role=dialog]').querySelector('.global-shortcut-preview input').disabled") is True
  evaluate(main_page(),"(document.querySelector('.trigger-editor').closest('[role=dialog]').querySelector('.base-dialog-head>.icon-button').click(),true)")
  eventually(lambda:evaluate(main_page(),"!document.querySelector('.trigger-editor')"),5)
 evaluate(main_page(),"(document.querySelector('#key-launcher-editor').closest('[role=dialog]').querySelector('.base-dialog-head>.icon-button').click(),true)")
 evaluate(main_page(),"(document.querySelector('.keys').closest('[role=dialog]').querySelector('.base-dialog-head>.icon-button').click(),true)")
 print('MONO_GLOBAL_SHORTCUT_DIALOGS_PASS: all four real dialogs expose global checkbox; hold retains repeat',flush=True)

def test_global_shortcut_input(shortcut,target):
 # Test actual Windows RegisterHotKey and enabled mouse hook. Send only rare
 # test chords and only while the isolated fixture itself owns foreground.
 from ctypes import wintypes
 user32=ctypes.WinDLL('user32',use_last_error=True)
 user32.GetForegroundWindow.restype=wintypes.HWND
 user32.GetWindowThreadProcessId.argtypes=[wintypes.HWND,ctypes.POINTER(wintypes.DWORD)]
 user32.GetAsyncKeyState.argtypes=[ctypes.c_int];user32.GetAsyncKeyState.restype=ctypes.c_short
 def foreground():
  pid=wintypes.DWORD();user32.GetWindowThreadProcessId(user32.GetForegroundWindow(),ctypes.byref(pid));return pid.value==desktop.pid
 base={'pluginId':target['pluginId'],'actionId':'pause','params':{},'enabled':True,'global':True}
 added=[{**base,'shortcut':'Ctrl+Alt+F20','trigger':trigger,**({'repeatWhileHeld':True} if trigger=='hold' else {})} for trigger in ('keyboard','double','hold')]
 added.extend([{**base,'shortcut':'Ctrl+Alt+F19','trigger':'keyboard'},{**base,'shortcut':'Ctrl+Alt+Shift+back','trigger':'mouse'}])
 result=shortcut('updateBindings',{'remove':[],'add':added});test_rows=[b for b in result if b['shortcut'] in ['Ctrl+Alt+F20','Ctrl+Alt+F19','Ctrl+Alt+Shift+back']]
 ids={f"{b['shortcut']}:{b['trigger']}":b['id'] for b in test_rows};assert len(ids)==5 and all(b['global'] for b in test_rows),test_rows
 try:
  registered=shortcut('syncGlobalBindings',{'enabled':True});assert set(ids.values())<=set(registered['registered']) and set(ids.values())<=set(registered['handled']),registered
  print('MONO_GLOBAL_SHORTCUT_REGISTRATION_PASS: keyboard/double/hold share one Windows chord; mouse hook and single-only chord registered',flush=True)
  original_foreground=user32.GetForegroundWindow()
  if '--focus-fixture-input' in sys.argv and not foreground():
   # Only focus the isolated test window, never another running Mono instance.
   existing=subprocess.check_output(['powershell','-NoProfile','-Command',"Get-Process mono-player -ErrorAction SilentlyContinue | Select-Object -ExpandProperty Id"],encoding='utf8',creationflags=no_window)
   pids=[int(line.strip()) for line in existing.splitlines() if line.strip().isdigit()]
   if pids==[desktop.pid]:
    windows=[];callback=ctypes.WINFUNCTYPE(wintypes.BOOL,wintypes.HWND,wintypes.LPARAM)
    @callback
    def collect(hwnd,unused):
     pid=wintypes.DWORD();user32.GetWindowThreadProcessId(hwnd,ctypes.byref(pid))
     if pid.value==desktop.pid and user32.IsWindowVisible(hwnd):
      rect=wintypes.RECT();user32.GetWindowRect(hwnd,ctypes.byref(rect));windows.append(((rect.right-rect.left)*(rect.bottom-rect.top),hwnd))
     return True
    user32.EnumWindows(collect,0);user32.SetForegroundWindow.argtypes=[wintypes.HWND]
    if windows:user32.SetForegroundWindow(max(windows)[1]);time.sleep(.2)
  listener=evaluate(main_page(),"(async()=>{window.__monoShortcutEvents=[];const api=window.__TAURI_INTERNALS__;return await api.invoke('plugin:event|listen',{event:'mono-global-shortcut',target:{kind:'Any'},handler:api.transformCallback(e=>window.__monoShortcutEvents.push(e.payload))})})()")
  assert isinstance(listener,int),listener
  if not foreground() or any(user32.GetAsyncKeyState(k)&0x8000 for k in (0xA2,0xA4,0xA0,0x5b,0x5c)):
   # If foreground acquisition is denied, exercise the fixture's specific
   # named native message thread. This never posts to another application or
   # injects physical system-wide input. Real hold timing is also unit tested.
   marker=fixture/'global-shortcut-thread.json'
   if marker.is_file():
    native=json.loads(marker.read_text(encoding='utf8'));worker=int(native['thread']);hotkeys={key['virtualKey']:key['id'] for key in native['keys']}
    kernel=ctypes.WinDLL('kernel32',use_last_error=True);kernel.OpenThread.argtypes=[wintypes.DWORD,wintypes.BOOL,wintypes.DWORD];kernel.OpenThread.restype=wintypes.HANDLE
    kernel.GetProcessIdOfThread.argtypes=[wintypes.HANDLE];kernel.GetProcessIdOfThread.restype=wintypes.DWORD;kernel.CloseHandle.argtypes=[wintypes.HANDLE]
    handle=kernel.OpenThread(0x0800,False,worker);assert handle,ctypes.WinError(ctypes.get_last_error())
    try:assert kernel.GetProcessIdOfThread(handle)==desktop.pid
    finally:kernel.CloseHandle(handle)
    user32.PostThreadMessageW.argtypes=[wintypes.DWORD,wintypes.UINT,wintypes.WPARAM,wintypes.LPARAM]
    assert user32.PostThreadMessageW(worker,0x0312,hotkeys[0x82],0),ctypes.WinError(ctypes.get_last_error())
    eventually(lambda:evaluate(main_page(),"window.__monoShortcutEvents") == [ids['Ctrl+Alt+F19:keyboard']],4)
    evaluate(main_page(),"(window.__monoShortcutEvents.length=0,true)")
    assert user32.PostThreadMessageW(worker,0x0312,hotkeys[0x83],0)
    time.sleep(.07)
    assert user32.PostThreadMessageW(worker,0x0312,hotkeys[0x83],0)
    time.sleep(.4);assert evaluate(main_page(),"window.__monoShortcutEvents")==[ids['Ctrl+Alt+F20:double']]
    print('MONO_GLOBAL_SHORTCUT_MESSAGE_PASS: targeted fixture Windows message loop delivered single-release and double events, no duplicate single',flush=True)
   print('MONO_GLOBAL_INPUT_SKIPPED: fixture is not exclusively foreground or physical modifiers are active',flush=True);return
  ULONG_PTR=ctypes.c_size_t
  class KEYBDINPUT(ctypes.Structure):_fields_=[('wVk',wintypes.WORD),('wScan',wintypes.WORD),('dwFlags',wintypes.DWORD),('time',wintypes.DWORD),('dwExtraInfo',ULONG_PTR)]
  class MOUSEINPUT(ctypes.Structure):_fields_=[('dx',wintypes.LONG),('dy',wintypes.LONG),('mouseData',wintypes.DWORD),('dwFlags',wintypes.DWORD),('time',wintypes.DWORD),('dwExtraInfo',ULONG_PTR)]
  class UNION(ctypes.Union):_fields_=[('ki',KEYBDINPUT),('mi',MOUSEINPUT)]
  class INPUT(ctypes.Structure):_anonymous_=('u',);_fields_=[('type',wintypes.DWORD),('u',UNION)]
  user32.SendInput.argtypes=[wintypes.UINT,ctypes.POINTER(INPUT),ctypes.c_int];user32.SendInput.restype=wintypes.UINT
  held=[]
  def key(vk,down=True):
   if down:assert foreground(),'Only send synthetic keypresses to the foreground fixture'
   event=INPUT();event.type=1;event.ki=KEYBDINPUT(vk,0,0 if down else 2,0,0)
   assert user32.SendInput(1,ctypes.byref(event),ctypes.sizeof(INPUT))==1,ctypes.WinError(ctypes.get_last_error())
   if down:held.append(vk)
   elif vk in held:held.remove(vk)
  def kdown(vk):
   key(0xA2);key(0xA4);key(vk)
  def kup(vk):
   key(vk,False);key(0xA4,False);key(0xA2,False)
  def values():return evaluate(main_page(),"window.__monoShortcutEvents.slice()") or []
  def clear():evaluate(main_page(),"(window.__monoShortcutEvents.length=0,true)")
  try:
   # F19: even when no double or hold shares the chord, single waits for release.
   kdown(0x82);time.sleep(.65);assert values()==[],values();kup(0x82);eventually(lambda:values()==[ids['Ctrl+Alt+F19:keyboard']],3);clear()
   # F20: a short press is delayed until the double window closes.
   kdown(0x83);time.sleep(.06);assert values()==[];kup(0x83);time.sleep(.08);assert values()==[],values();eventually(lambda:values()==[ids['Ctrl+Alt+F20:keyboard']],3);clear()
   kdown(0x83);time.sleep(.035);kup(0x83);time.sleep(.055);kdown(0x83);time.sleep(.045);kup(0x83);time.sleep(.35);assert values()==[ids['Ctrl+Alt+F20:double']],values();clear()
   kdown(0x83);time.sleep(.32);assert values()==[],values();time.sleep(.46);assert len(values())>=2 and set(values())=={ids['Ctrl+Alt+F20:hold']},values();kup(0x83);time.sleep(.35);assert set(values())=={ids['Ctrl+Alt+F20:hold']},values();count=len(values());time.sleep(.25);assert len(values())==count,values();clear()
   # The hook handles only the configured button+modifier combination, never movement.
   key(0xA2);key(0xA4);key(0xA0);assert foreground()
   for flags in (0x0080,0x0100):
    event=INPUT();event.type=0;event.mi=MOUSEINPUT(0,0,1,flags,0,0);assert user32.SendInput(1,ctypes.byref(event),ctypes.sizeof(INPUT))==1
   key(0xA0,False);key(0xA4,False);key(0xA2,False);eventually(lambda:values()==[ids['Ctrl+Alt+Shift+back:mouse']],3)
   print('MONO_GLOBAL_SHORTCUT_INPUT_PASS: real keyboard release, double, hold repeat and mouse event delivered without duplicate single',flush=True)
  finally:
   for vk in list(reversed(held)):key(vk,False)
   if '--focus-fixture-input' in sys.argv and original_foreground and foreground():
    user32.SetForegroundWindow.argtypes=[wintypes.HWND];user32.SetForegroundWindow(original_foreground)
 finally:
  shortcut('updateBindings',{'remove':list(ids.values()),'add':[]});shortcut('syncGlobalBindings',{'enabled':False})

def test_native_shortcut_catalog():
 # Use the existing authenticated local Remote caller to inspect only this
 # isolated Host's active Client instance, then call the same Tauri bridge
 # used by the real shortcut settings UI. No additional service or permission.
 def instance():return next((i for i in local_call('mono.plugin-manager-host-service','listInstances',{}) if i['pluginId']=='mono.shortcuts' and i['state']=='running'),None)
 activation=eventually(instance,20)
 def shortcut(method,params):
  frame={'pluginId':'mono.shortcuts','instanceId':activation['instanceId'],'request':{'apiVersion':2,'requestId':uuid.uuid4().hex,'method':'services.call','params':{'serviceId':'mono.shortcut-desktop-service','method':method,'params':params}}}
  result=evaluate(main_page(),f"window.__TAURI_INTERNALS__.invoke('plugin_host_request',{json.dumps(frame)})")
  assert result and result['code']==1,result;return result['data']
 assert shortcut('getEnabled',{}) is False
 assert old_binding in shortcut('listBindings',{}),shortcut('listBindings',{})
 assert shortcut('setEnabled',{'enabled':True}) is True
 shortcut('removeBinding',{'bindingId':'fixture-existing'})
 actions=shortcut('listActions',{});expected=set()
 for path in [*(repo/'src/mono-host/contracts/src').glob('*.json'),*(repo/'src/mono-desktop/src/plugins').glob('*/remote.json')]:
  value=json.loads(path.read_text(encoding='utf8'))
  if isinstance(value,dict):
   for entry in value.get('contributions',[]):
    if entry['extension']=='mono.shortcuts':expected.add((value['serviceId'],entry['method'],entry['id']))
 actual={(item['serviceId'],item['method'],item['shortcut']['id']) for item in actions}
 assert expected<=actual,(expected-actual)
 client_action=next(item for item in actions if item['pluginId']=='mono.all-songs-ui' and item['shortcut']['id']=='open-page')
 saved=shortcut('saveBinding',{'pluginId':client_action['pluginId'],'actionId':'open-page','shortcut':'Ctrl+Alt+F10','params':{},'global':False})
 client_binding=next(i for i in saved if i['shortcut']=='Ctrl+Alt+F10')
 client=shortcut('invokeBinding',{'bindingId':client_binding['id']})['client']
 assert client['pluginId']==client_action['pluginId'] and client['actionId']=='open-page' and client['instanceId'] in [i['instanceId'] for i in running_instances(client_action['pluginId'])],client
 shortcut('removeBinding',{'bindingId':client_binding['id']})
 # Exact settings-panel save: Right arrow bound to Next for click and hold.
 next_action=next(item for item in actions if item['serviceId']=='mono.playback-queue-host-service' and item['shortcut']['id']=='next')
 next_target={'pluginId':next_action['pluginId'],'actionId':'next','shortcut':'Right','panelKey':'→','params':{},'enabled':True,'global':False}
 saved=shortcut('updateBindings',{'remove':[],'add':[{**next_target,'trigger':'keyboard'},{**next_target,'trigger':'hold','repeatWhileHeld':True}]})
 right=[i for i in saved if i['shortcut']=='Right' and i['panelKey']=='→'];assert {i['trigger'] for i in right}=={'keyboard','hold'},right
 assert next(i for i in right if i['trigger']=='hold')['repeatWhileHeld'] is True
 persisted=shortcut('listBindings',{});assert all(i in persisted for i in right)
 shortcut('updateBindings',{'remove':[i['id'] for i in right],'add':[]})
 print('MONO_SHORTCUT_SAVE_PASS: retained existing bindings; same Right arrow click/hold next-song saved and read back',flush=True)
 target=next(item for item in actions if item['serviceId']=='mono.playback-host-service' and item['method']=='pause' and item['shortcut']['id']=='pause')
 assert cli('status')['playback']['isPlaying']
 result=shortcut('saveBinding',{'pluginId':target['pluginId'],'actionId':'pause','shortcut':'Ctrl+Alt+F11','params':{},'global':True})
 binding=next(i for i in result if i['shortcut']=='Ctrl+Alt+F11')
 registrations=shortcut('syncGlobalBindings',{'enabled':True});assert binding['id'] in registrations['registered'],registrations
 stored=json.loads((fixture/'data/desktop-shortcuts.json').read_text(encoding='utf8'));assert stored['enabled'] is True and binding['id'] in [i['id'] for i in stored['bindings']]
 shortcut('invokeBinding',{'bindingId':binding['id']});eventually(lambda:not cli('status')['playback']['isPlaying'])
 shortcut('removeBinding',{'bindingId':binding['id']});shortcut('syncGlobalBindings',{'enabled':False});cli('resume');eventually(lambda:cli('status')['playback']['isPlaying'])
 if '--global-gestures' in sys.argv:
  test_shortcut_dialogs();test_global_shortcut_input(shortcut,target)
 if '--open-key-panel' in sys.argv:
  if '--global-gestures' not in sys.argv:test_shortcut_dialogs()
  panel_action=eventually(lambda:next((a for a in shortcut('listActions',{}) if a['pluginId']=='mono.shortcuts' and a['serviceId']=='mono.shortcuts.panel' and a['shortcut']['id']=='open-shortcut-panel'),None),12)
  assert panel_action['method']=='open' and panel_action['shortcut']['label']=='打开键位面板',panel_action
  print('MONO_OPEN_SHORTCUT_PANEL_CATALOG_PASS: existing Client contribution directory contains the key-panel open action',flush=True)
  def reload_client():
   nonlocal activation
   previous=activation['instanceId']
   try:evaluate(main_page(),"(location.reload(),true)")
   except (OSError,ValueError):pass
   activation=eventually(lambda:next((i for i in running_instances('mono.shortcuts') if i['instanceId']!=previous),None),30)
   eventually(lambda:ui_ready(True),30)
   eventually(lambda:any(a['shortcut']['id']=='open-shortcut-panel' for a in shortcut('listActions',{})),12)
   time.sleep(.5)
  params={'pluginId':panel_action['pluginId'],'actionId':panel_action['shortcut']['id'],'shortcut':'Ctrl+Alt+K','panelKey':'K','trigger':'keyboard','params':{}}
  rows=shortcut('saveBinding',{**params,'global':False});local_panel_binding=next(b for b in rows if b['shortcut']=='Ctrl+Alt+K')
  reload_client()
  assert not evaluate(main_page(),"!!document.querySelector('.settings-drawer-panel')")
  def press_panel():
   return evaluate(main_page(),"(()=>{const key={key:'k',code:'KeyK',ctrlKey:true,altKey:true,bubbles:true,cancelable:true};document.body.dispatchEvent(new KeyboardEvent('keydown',key));window.dispatchEvent(new KeyboardEvent('keyup',key));return true})()")
  press_panel();eventually(lambda:evaluate(main_page(),"!!document.querySelector('[data-shortcut-panel] .keys')"),10)
  assert not evaluate(main_page(),"!!document.querySelector('.settings-drawer-panel')")
  evaluate(main_page(),"(document.querySelector('[data-shortcut-panel] .base-dialog-head>.icon-button').click(),true)")
  eventually(lambda:evaluate(main_page(),"!document.querySelector('[data-shortcut-panel]')"),5)
  print('MONO_OPEN_SHORTCUT_PANEL_LOCAL_PASS: saved key opens the actual panel without the settings drawer',flush=True)
  # A fresh Client with a saved global binding must register it automatically.
  updated=shortcut('updateBindings',{'remove':[local_panel_binding['id']],'add':[{**params,'global':True}]});global_panel_binding=next(b for b in updated if b['shortcut']=='Ctrl+Alt+K')
  reload_client()
  marker=fixture/'global-shortcut-thread.json'
  def registration():
   if not marker.is_file():return None
   data=json.loads(marker.read_text(encoding='utf8'));return data if any(k['virtualKey']==0x4B for k in data['keys']) else None
  native=eventually(registration,10);worker=int(native['thread']);chord=next(k['id'] for k in native['keys'] if k['virtualKey']==0x4B)
  from ctypes import wintypes
  kernel=ctypes.WinDLL('kernel32',use_last_error=True);kernel.OpenThread.argtypes=[wintypes.DWORD,wintypes.BOOL,wintypes.DWORD];kernel.OpenThread.restype=wintypes.HANDLE
  kernel.GetProcessIdOfThread.argtypes=[wintypes.HANDLE];kernel.GetProcessIdOfThread.restype=wintypes.DWORD;kernel.CloseHandle.argtypes=[wintypes.HANDLE]
  handle=kernel.OpenThread(0x0800,False,worker);assert handle
  try:assert kernel.GetProcessIdOfThread(handle)==desktop.pid
  finally:kernel.CloseHandle(handle)
  user32=ctypes.WinDLL('user32',use_last_error=True);user32.PostThreadMessageW.argtypes=[wintypes.DWORD,wintypes.UINT,wintypes.WPARAM,wintypes.LPARAM]
  assert user32.PostThreadMessageW(worker,0x0312,chord,0)
  eventually(lambda:evaluate(main_page(),"!!document.querySelector('[data-shortcut-panel] .keys')"),10)
  assert not evaluate(main_page(),"!!document.querySelector('.settings-drawer-panel')")
  evaluate(main_page(),"(document.querySelector('[data-shortcut-panel] .base-dialog-head>.icon-button').click(),true)")
  eventually(lambda:evaluate(main_page(),"!document.querySelector('[data-shortcut-panel]')"),5)
  shortcut('removeBinding',{'bindingId':global_panel_binding['id']});shortcut('syncGlobalBindings',{'enabled':False})
  print('MONO_OPEN_SHORTCUT_PANEL_GLOBAL_PASS: registered Windows chord notification opens the actual panel without the settings drawer',flush=True)

 print('MONO_SHORTCUT_CONTRIBUTIONS_PASS: all',len(expected),'native actions listed, binding saved and invoked through actual Client, then removed',flush=True)

def host_generations():
 rows=[i for i in local_call('mono.plugin-manager-host-service','listInstances',{}) if i['hostOwned'] and i['state']=='running']
 result={i['pluginId']:i['instanceId'] for i in rows}
 assert len(rows)==len(result),'duplicate running native providers'
 return result

def assert_shared_providers(previous):
 current=host_generations()
 assert all(current.get(plugin)==instance for plugin,instance in previous.items()),(previous,current)
 return current

def running_instances(plugin):
 return [i for i in local_call('mono.plugin-manager-host-service','listInstances',{}) if i['pluginId']==plugin and i['state']=='running' and not i['hostOwned']]
def native_call(page,activation,service,method,params):
 frame={'pluginId':activation['pluginId'],'instanceId':activation['instanceId'],'request':{'apiVersion':2,'requestId':uuid.uuid4().hex,'method':'services.call','params':{'serviceId':service,'method':method,'params':params}}}
 return evaluate(page,f"window.__TAURI_INTERNALS__.invoke('plugin_host_request',{json.dumps(frame)})")
def test_window_and_startup():
 # Same actual startup provider catalog is exposed to UI and selected through Remote.
 style=eventually(lambda:next(iter(running_instances('mono.startup-style-ui')),None))
 service='mono.ui-theme-host-service'
 snapshot=native_call(main_page(),style,service,'listStartupStyles',{})
 assert snapshot['code']==1,snapshot
 expected=json.loads((repo/'src/mono-web/src/plugins/startup-ui/package.json').read_text(encoding='utf8'))['mono']['plugin']['id']
 assert snapshot['data']['defaultId']==expected and snapshot['data']['selectedId']==expected,snapshot
 if '--external-startup' in sys.argv:
  ids=[x['id'] for x in snapshot['data']['styles']]
  assert ids==[expected,'org.mono.whale','org.mono.startup-screen'],ids
  chosen='org.mono.startup-screen'
 else:chosen=expected
 selected=native_call(main_page(),style,service,'selectStartupStyle',{'id':chosen});assert selected['code']==1 and selected['data']['selectedId']==chosen,selected
 print('MONO_STARTUP_CONTRIBUTIONS_PASS: actual Remote defaultId and persistent selection',flush=True)
 open_actor=eventually(lambda:next(iter(running_instances('mono.playback')),None))
 main_lyrics=eventually(lambda:next(iter(running_instances('mono.desktop-lyrics')),None))
 service='mono.window-desktop-service'
 frame={'pluginId':open_actor['pluginId'],'instanceId':open_actor['instanceId'],'request':{'apiVersion':2,'requestId':uuid.uuid4().hex,'method':'services.resolve','params':{'serviceId':service}}}
 resolved=evaluate(main_page(),f"window.__TAURI_INTERNALS__.invoke('plugin_host_request',{json.dumps(frame)})")
 assert resolved['code']==1 and resolved['data']['provider']['carrier']=='desktop',resolved
 assert native_call(main_page(),open_actor,'mono.window-host-service','windowVisible',{})['code']!=1
 result=native_call(main_page(),open_actor,service,'openWindow',{});assert result and result['code']==1,result
 def lyrics_page():
  with opener.open(f'http://127.0.0.1:{debug}/json/list',timeout=2) as f: pages=json.load(f)
  return next((x['webSocketDebuggerUrl'] for x in pages if x.get('type')=='page' and '?desktopLyrics' in x.get('url','')),None)
 url=eventually(lyrics_page,20)
 def other():return next((i for i in running_instances('mono.desktop-lyrics') if i['instanceId']!=main_lyrics['instanceId']),None)
 added=eventually(other,20)
 # A forged instance identifier from another actual WebView is denied by Host.
 wrong=native_call(main_page(),added,service,'windowVisible',{});assert wrong and wrong['code']==5,wrong
 wrong=native_call(url,main_lyrics,service,'windowVisible',{});assert wrong and wrong['code']==5,wrong
 wrong=evaluate(url,"window.__TAURI_INTERNALS__.invoke('plugin_host_bootstrap',{scope:'application'}).then(()=>false,()=>true)");assert wrong is True,wrong
 result=native_call(main_page(),open_actor,service,'closeWindow',{});assert result and result['code']==1,result
 eventually(lambda:all(i['instanceId']!=added['instanceId'] for i in running_instances('mono.desktop-lyrics')),15)
 assert any(i['instanceId']==main_lyrics['instanceId'] for i in running_instances('mono.desktop-lyrics'))
 print('MONO_NATIVE_WINDOW_OWNERSHIP_PASS: real desktop lyric window, cross-window identity/role denied, exact instance retired without affecting main',flush=True)

last_ui=None
def ui_ready(track=False):
 global last_ui
 url=main_page()
 if not url:return None
 data=evaluate(url,"({text:document.body.innerText,app:!!document.querySelector('#app'),ready:document.readyState,tauri:!!window.__TAURI_INTERNALS__})")
 if data!=last_ui:
  print('CDP page state:',repr(data)[:600],flush=True);last_ui=data
 if data and data['app'] and data['tauri'] and data['ready']=='complete' and len(data['text'])>25 and ('Mono architecture silence' in data['text'] if track else True):return data
 return None

try:
 assert not cli("status")["running"]
 state=cli("start","--profile","all");pid=state["pid"];assert state["running"]
 startup_providers=host_generations()
 desktop_ids={'mono.window-desktop-service','mono.tray-desktop-service','mono.shortcut-desktop-service'}
 assert not desktop_ids.intersection(startup_providers),startup_providers
 assert {"mono.subprocess","mono.gateway-host-service","mono.playback-host-service","mono.library-host-service","mono.file-storage-host-service"}<=startup_providers.keys()
 if '--external-startup' in sys.argv:
  for directory,plugin_id in [('startup-screen','org.mono.startup-screen'),('whale-startup','org.mono.whale')]:
   archive=next((repo/'plugins'/directory).glob('*.mono-plugin'));cli('plugins','install',str(archive));cli('plugins','enable',plugin_id,'--grant-all')
 cli("play","--file",str(silence));playing=eventually(lambda:(s if (s:=cli("status"))["playback"]["isPlaying"] else None));assert playing["pid"]==pid
 print("CLI playing synthetic silence; host",pid,flush=True)
 start_desktop();page=eventually(lambda:ui_ready(True),45);print("Desktop rendered shared Vue with live track:",page['text'][:350],flush=True)
 active=cli("status");assert active["pid"]==pid and active["playback"]["isPlaying"],active
 assert active["playback"]["position"]>=playing["playback"]["position"],active
 # Native Tauri rejection must retain the canonical shared code rather than a carrier-specific spelling.
 native_error=evaluate(main_page(),"""(async()=>{try{await window.__TAURI_INTERNALS__.invoke('plugin_host_bootstrap',{scope:'invalid-fixture'});return null}catch(error){return error}})()""")
 assert native_error and native_error["code"]=="INVALID_ARGUMENT" and isinstance(native_error["message"],str),native_error
 print("MONO_NATIVE_ERROR_ENVELOPE_PASS: actual Tauri/Named Pipe rejection uses shared structured code",flush=True)
 application_providers=assert_shared_providers(startup_providers)
 assert {"mono.desktop-lyrics-host-service","mono.window-desktop-service","mono.tray-desktop-service","mono.shortcut-desktop-service","mono.settings-host-service","mono.ui-theme-host-service"}<=application_providers.keys()
 print("MONO_NATIVE_ASSEMBLY_DESKTOP_PASS: CLI generations reused; application providers mounted once",flush=True)
 # All CLI controls must still reach that same host while Desktop is connected.
 cli("pause");assert not cli("status")["playback"]["isPlaying"]
 cli("resume");eventually(lambda:cli("status")["playback"]["isPlaying"])
 print("Same PID after Desktop connection; CLI pause/resume works",flush=True)
 if "--window-ownership" in sys.argv:test_window_and_startup()
 if "--tray" in sys.argv:test_lazy_tray(pid)
 assert_shared_providers(application_providers)
 # With Desktop attached, enable/disable the third carrier without touching playback.
 with socket.socket() as reserve:reserve.bind(("127.0.0.1",0));web_port=reserve.getsockname()[1]
 web=cli("web","start","--port",str(web_port));assert web["enabled"]
 with opener.open(f"http://127.0.0.1:{web_port}/",timeout=5) as response:assert response.status==200
 local=f"http://127.0.0.1:{web_port}"
 token=urllib.parse.parse_qs(urllib.parse.urlparse(web['entry']).fragment)['mono-connect'][0]
 def post_web(path,value,headers={}):
  req=urllib.request.Request(local+path,data=json.dumps(value).encode(),method='POST',headers={'Content-Type':'application/json','Origin':local,**headers})
  with opener.open(req,timeout=10) as response:return json.load(response),response.headers
 login,headers=post_web('/api/mono/auth/exchange',{'token':token});assert login['code']==1
 session={'Cookie':headers['Set-Cookie'].split(';',1)[0],'X-Mono-Csrf':login['data']['csrf']}
 page,_=post_web('/api/mono/page',{},session);assert page['code']==1;session['X-Mono-Page']=page['data']['page']
 with socket.create_connection(('127.0.0.1',web_port),timeout=5) as ws:
  key=base64.b64encode(os.urandom(16)).decode();ws.sendall(f"GET /api/mono/events?page={page['data']['page']} HTTP/1.1\r\nHost: 127.0.0.1:{web_port}\r\nOrigin: {local}\r\nCookie: {session['Cookie']}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Key: {key}\r\n\r\n".encode());header=b''
  while b'\r\n\r\n' not in header:header+=ws.recv(1024)
  assert b' 101 ' in header,header
  bootstrap,_=post_web('/api/mono/host/bootstrap',{'scope':'application','profile':'all'},session);assert bootstrap['code']==1,bootstrap
  browser_actor=next(a for a in bootstrap['data'] if a['manifest']['id']=='mono.playback')
  assert not {'mono.shortcuts','mono.desktop-lyrics','mono.window-controls-ui'}.intersection(a['manifest']['id'] for a in bootstrap['data'])
  ready,_=post_web('/api/mono/host/ready',{'pluginId':'mono.playback','instanceId':browser_actor['instanceId']},session);assert ready['code']==1,ready
  denied,_=post_web('/api/mono/host/request',{'pluginId':'mono.playback','instanceId':browser_actor['instanceId'],'request':{'apiVersion':2,'requestId':uuid.uuid4().hex,'method':'services.call','params':{'serviceId':'mono.window-desktop-service','method':'windowVisible','params':{}}}},session)
  assert denied['code']!=1,denied
  print('MONO_BROWSER_NATIVE_DENIAL_PASS: authenticated Browser Client cannot invoke Desktop-owned window service',denied,flush=True)
 assert cli("status")["pid"]==pid and cli("status")["playback"]["isPlaying"]
 assert not cli("web","stop")["enabled"]
 assert cli("status")["pid"]==pid and ui_ready(True)
 print("Web started and stopped while Desktop and CLI shared active playback",flush=True)
 # The desktop WebView is a normal frontend using the native service; no separate playback process is created.
 if "--owner" in sys.argv:
  desktop.terminate();desktop.wait(timeout=10);desktop=None
  assert cli("status")["pid"]==pid and cli("status")["playback"]["isPlaying"],"Independent CLI host must survive desktop failure"
  eventually(lambda:not desktop_ids.intersection(host_generations()),20)
  print("CLI-owned Host survived abnormal Desktop termination; all Desktop services revoked",flush=True)
  start_desktop();eventually(lambda:ui_ready(True),40)
  reconnected=host_generations();assert all(reconnected.get(plugin)!=application_providers[plugin] for plugin in desktop_ids)
  assert_shared_providers(startup_providers)
  if '--external-startup' in sys.argv:
   actor=eventually(lambda:next(iter(running_instances('mono.startup-style-ui')),None));snapshot=native_call(main_page(),actor,'mono.ui-theme-host-service','listStartupStyles',{})
   assert snapshot['code']==1 and snapshot['data']['selectedId']=='org.mono.startup-screen',snapshot
   assert any(i['id']=='org.mono.whale' and not i['builtin'] for i in snapshot['data']['styles'])
   print('MONO_EXTERNAL_STARTUP_SELECTION_PASS: two installed third-party contributions ordered; selected external survives Desktop reconnect',flush=True)
 cli("stop");assert not cli("status")["running"];desktop.wait(timeout=15);desktop=None
 # Starting Desktop first also spawns the only host, then CLI reuses it.
 start_desktop();second=eventually(lambda:(s if (s:=cli("status"))["running"] else None),40);assert second["pid"]!=pid
 page=eventually(lambda:ui_ready(),40);assert cli("start")["pid"]==second["pid"]
 print("Desktop-first launch: shared host",second["pid"],flush=True)
 # Close through the main frontend's actual host window-control service, not force termination.
 url=main_page();res=evaluate(url,"(async()=>{const invoke=window.__TAURI_INTERNALS__.invoke;const profile=await invoke('plugin_host_profile_read',{});return !!profile})()")
 assert res is True,res
 # Actual desktop close button uses authorized mono.window-desktop-service; default closeAction is exit.
 try:evaluate(url,"(function(){const close=document.querySelector('button.window-control.close');if(!close)return false;close.click();return true})()")
 except (OSError,ValueError):pass
 desktop.wait(timeout=15);desktop=None;eventually(lambda:not cli("status")["running"],15)
 if "--owner" in sys.argv:
  import ctypes.wintypes as wintypes
  kernel=ctypes.WinDLL('kernel32',use_last_error=True)
  kernel.OpenProcess.argtypes=[wintypes.DWORD,wintypes.BOOL,wintypes.DWORD];kernel.OpenProcess.restype=wintypes.HANDLE
  kernel.WaitForSingleObject.argtypes=[wintypes.HANDLE,wintypes.DWORD];kernel.WaitForSingleObject.restype=wintypes.DWORD
  kernel.CloseHandle.argtypes=[wintypes.HANDLE]
  def children(parent):
   query=f"Get-CimInstance Win32_Process -Filter 'ParentProcessId={parent}' | Select-Object -ExpandProperty ProcessId"
   output=subprocess.check_output(['powershell','-NoProfile','-Command',query],encoding='utf8',creationflags=no_window)
   return [int(line) for line in output.splitlines() if line.strip().isdigit()]
  start_desktop();owned=eventually(lambda:(s if (s:=cli('status'))['running'] else None),40);eventually(lambda:ui_ready(),40)
  worker_ids=children(owned['pid']);assert worker_ids,"Host should have spawned native workers"
  ids=[owned['pid'],*worker_ids];handles=[kernel.OpenProcess(0x00100000,False,proc) for proc in ids];assert all(handles)
  try:
   desktop.terminate();desktop.wait(timeout=10);desktop=None
   eventually(lambda:not cli('status')['running'],25)
   for proc,handle in zip(ids,handles):assert kernel.WaitForSingleObject(handle,15000)==0, f"Desktop-owned Host/worker {proc} survived desktop exit"
   print('MONO_DESKTOP_OWNER_PASS: abnormal desktop termination, Host and workers exited',ids,flush=True)
  finally:
   for handle in handles:kernel.CloseHandle(handle)
 passed=True;print("MONO_DESKTOP_HOST_FIXTURE_PASS: real WebView, same host PID, playback continuity, CLI controls, clean shutdown",flush=True)
finally:
 try:
  if cli("status")["running"]:cli("stop")
 except Exception as e:print("Cleanup warning",e)
 if desktop is not None and desktop.poll() is None:
  desktop.terminate();desktop.wait(timeout=10)
 if passed:
  for _ in range(40):
   try:shutil.rmtree(fixture);break
   except OSError as e:
    if isinstance(e,PermissionError) or getattr(e,'winerror',None) in (32,145):time.sleep(.3)
    elif isinstance(e,FileNotFoundError):
     if not fixture.exists():break
    else:raise
  else:print('Temporary WebView2 test data retained for later cleanup:',fixture,flush=True)
 else:
  print("Fixture retained:",fixture)
  for log in (fixture/"desktop.log",fixture/"data/mono-cli.log"):
   if log.is_file():print(log.name,log.read_text(encoding="utf-8",errors="replace")[-5000:])
