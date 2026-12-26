//! Windows-global shortcuts owned by the Desktop plugin. Keyboard input uses
//! RegisterHotKey, not a system-wide keyboard hook. Only the physical keys of
//! already-pressed registered chords are sampled to detect release. The mouse
//! hook exists only with enabled global mouse bindings and handles only exact
//! configured middle/back/forward button combinations; it never logs input.
use super::gesture::{Action,Engine,Group};
use serde_json::{json,Value};
use std::{cell::RefCell,collections::BTreeMap,ptr,sync::{Mutex,OnceLock,mpsc},thread,time::{Duration,Instant}};
use tauri::Emitter;
use windows_sys::Win32::{Foundation::{LPARAM,LRESULT,WPARAM},System::{LibraryLoader::GetModuleHandleW,Threading::{GetCurrentProcessId,GetCurrentThreadId}},UI::{Input::KeyboardAndMouse::*,WindowsAndMessaging::*}};

const WAKE:u32=WM_APP+0x39;
#[derive(Clone,Copy,Eq,PartialEq,Ord,PartialOrd,Debug)]
struct Chord{modifiers:u32,key:u32}
#[derive(Clone,Copy,Eq,PartialEq,Ord,PartialOrd,Debug)]enum MouseButton{Middle,Back,Forward}
#[derive(Clone,Copy,Eq,PartialEq,Ord,PartialOrd,Debug)]struct MouseChord{modifiers:u32,button:MouseButton}
fn parts(value:&str)->Result<(u32,&str),String>{
 let mut parts=value.split('+').collect::<Vec<_>>();let key=parts.pop().filter(|key|!key.is_empty()).ok_or("Missing shortcut key")?;
 let mut mods=0;for part in parts{let bit=match part.to_ascii_lowercase().as_str(){"ctrl"=>MOD_CONTROL,"alt"=>MOD_ALT,"shift"=>MOD_SHIFT,"meta"=>MOD_WIN,_=>return Err(format!("Invalid modifier {part}"))};if mods&bit!=0{return Err("Duplicate shortcut modifier".into());}mods|=bit;}
 Ok((mods,key))
}
fn vk(key:&str)->Option<u32>{
 let upper=key.to_ascii_uppercase();if upper.len()==1{let b=upper.as_bytes()[0];if b.is_ascii_alphanumeric(){return Some(b as u32);}}
 if let Some(n)=upper.strip_prefix('F').and_then(|s|s.parse::<u32>().ok()).filter(|n|(1..=24).contains(n)){return Some(VK_F1 as u32+n-1);}
 Some(match upper.as_str(){"LEFT"|"ARROWLEFT"=>VK_LEFT,"RIGHT"|"ARROWRIGHT"=>VK_RIGHT,"UP"|"ARROWUP"=>VK_UP,"DOWN"|"ARROWDOWN"=>VK_DOWN,"PAGEUP"|"PGUP"=>VK_PRIOR,"PAGEDOWN"|"PGDN"=>VK_NEXT,"SPACE"=>VK_SPACE,"-"|"MINUS"=>VK_OEM_MINUS,"="|"EQUAL"=>VK_OEM_PLUS,","|"COMMA"=>VK_OEM_COMMA,"BACKSPACE"=>VK_BACK,"DELETE"|"DEL"=>VK_DELETE,"ESCAPE"|"ESC"=>VK_ESCAPE,"TAB"=>VK_TAB,"ENTER"=>VK_RETURN,"HOME"=>VK_HOME,"END"=>VK_END,"INSERT"=>VK_INSERT,_=>return None} as u32)
}
fn keyboard(value:&str)->Result<Chord,String>{let(modifiers,key)=parts(value)?;Ok(Chord{modifiers,key:vk(key).ok_or_else(||format!("Unsupported shortcut key {key}"))?})}
fn mouse(value:&str)->Result<MouseChord,String>{let(modifiers,key)=parts(value)?;let button=match key.to_ascii_lowercase().as_str(){"middle"=>MouseButton::Middle,"back"=>MouseButton::Back,"forward"=>MouseButton::Forward,_=>return Err("Unsupported global mouse button".into())};Ok(MouseChord{modifiers,button})}
pub(super) fn validate(value:&str,trigger:&str)->Result<(),String>{
 if trigger=="mouse"{mouse(value)?;}else{let chord=keyboard(value)?;if chord.modifiers==0{return Err("Global keyboard shortcuts require a modifier (Ctrl, Alt, Shift or Meta)".into());}}
 Ok(())
}
fn key_down(key:u32)->bool{unsafe{GetAsyncKeyState(key as i32) as u16&0x8000!=0}}
fn mouse_modifiers()->u32{(if key_down(VK_CONTROL as u32){MOD_CONTROL}else{0})|(if key_down(VK_MENU as u32){MOD_ALT}else{0})|(if key_down(VK_SHIFT as u32){MOD_SHIFT}else{0})|(if key_down(VK_LWIN as u32)||key_down(VK_RWIN as u32){MOD_WIN}else{0})}
fn desktop_focused()->bool{unsafe{let window=GetForegroundWindow();if window.is_null(){return false;}let mut pid=0;GetWindowThreadProcessId(window,&mut pid);pid==GetCurrentProcessId()}}
#[derive(Default)]struct MouseState{entries:BTreeMap<MouseChord,Action>,held:BTreeMap<MouseButton,String>,completed:Vec<String>}
thread_local!{static MOUSE_STATE:RefCell<MouseState>=RefCell::new(MouseState::default());}
unsafe extern "system" fn mouse_hook(code:i32,wparam:WPARAM,lparam:LPARAM)->LRESULT{
 if code>=0&&lparam!=0{
  let message=wparam as u32;
  let event=match message{
   WM_MBUTTONDOWN=>Some((MouseButton::Middle,true)),WM_MBUTTONUP=>Some((MouseButton::Middle,false)),
   WM_XBUTTONDOWN|WM_XBUTTONUP=>{let raw=unsafe{(*(lparam as *const MSLLHOOKSTRUCT)).mouseData};let button=match(raw>>16)as u16{XBUTTON1=>Some(MouseButton::Back),XBUTTON2=>Some(MouseButton::Forward),_=>None};button.map(|b|(b,message==WM_XBUTTONDOWN))},_=>None};
  if let Some((button,down))=event{
   let consumed=MOUSE_STATE.with(|cell|{let Ok(mut state)=cell.try_borrow_mut()else{return false;};
    if down{let chord=MouseChord{modifiers:mouse_modifiers(),button};if let Some(id)=state.entries.get(&chord).map(|a|a.id.clone()){state.held.insert(button,id);return true;}}
    else if let Some(id)=state.held.remove(&button){state.completed.push(id);return true;}
    false
   });
   // Only explicitly configured combinations replace the original button's
   // system behaviour. All movement and unrelated buttons pass untouched.
   if consumed{return 1;}
  }
 }
 unsafe{CallNextHookEx(ptr::null_mut(),code,wparam,lparam)}
}
fn emit(app:&tauri::AppHandle,actions:Vec<String>){for id in actions{let _=app.emit_to("main","mono-global-shortcut",&id);}}
struct Registered{key:u32,group:Group}
struct Native{keys:BTreeMap<i32,Registered>,mouse:HHOOK,engine:Engine}
impl Default for Native{fn default()->Self{Self{keys:BTreeMap::new(),mouse:ptr::null_mut(),engine:Engine::default()}}}
impl Native{
 fn clear(&mut self){for id in self.keys.keys(){unsafe{UnregisterHotKey(ptr::null_mut(),*id);}}self.keys.clear();let mut old:MSG=unsafe{std::mem::zeroed()};while unsafe{PeekMessageW(&mut old,ptr::null_mut(),WM_HOTKEY,WM_HOTKEY,PM_REMOVE)}!=0{}if !self.mouse.is_null(){unsafe{UnhookWindowsHookEx(self.mouse);};self.mouse=ptr::null_mut();}MOUSE_STATE.with(|cell|*cell.borrow_mut()=MouseState::default());self.engine.clear();}
 fn replace(&mut self,bindings:Vec<Value>)->Value{
  self.clear();let mut groups:BTreeMap<Chord,Group>=BTreeMap::new();let mut mouse_bindings=BTreeMap::new();let mut registered=Vec::new();let mut handled=Vec::new();let mut conflicts=Vec::new();let mut labels=BTreeMap::new();
  for binding in bindings.into_iter().filter(|b|b["enabled"]!=false){
   let(Some(id),Some(shortcut),Some(trigger))=(binding["id"].as_str(),binding["shortcut"].as_str(),binding["trigger"].as_str())else{continue;};
   labels.insert(id.to_owned(),shortcut.to_owned());
   let action=Action{id:id.into(),global:binding["global"]==true,repeat:binding["repeatWhileHeld"]==true};
   if action.global{if let Err(error)=validate(shortcut,trigger){conflicts.push(format!("{shortcut}: {error}"));continue;}}
   if trigger=="mouse"{if action.global{match mouse(shortcut){Ok(chord)=>{mouse_bindings.insert(chord,action);},Err(error)=>conflicts.push(format!("{shortcut}: {error}"))}}continue;}
   let Ok(chord)=keyboard(shortcut)else{continue;};let group=groups.entry(chord).or_default();match trigger{"keyboard"=>group.single=Some(action),"double"=>group.double=Some(action),"hold"=>group.hold=Some(action),_=>{}}
  }
  let mut id=1;
  for(chord,group)in groups.into_iter().filter(|(_,group)|group.has_global()){
   // Register exactly once even when single/double/hold share the chord.
   if unsafe{RegisterHotKey(ptr::null_mut(),id,chord.modifiers|MOD_NOREPEAT,chord.key)}!=0{
    registered.extend(group.actions().filter(|a|a.global).map(|a|a.id.clone()));handled.extend(group.actions().map(|a|a.id.clone()));self.keys.insert(id,Registered{key:chord.key,group});id+=1;
   }else{let error=std::io::Error::last_os_error();for a in group.actions().filter(|a|a.global){conflicts.push(format!("{}: {error}",labels.get(&a.id).unwrap_or(&a.id)));}}
  }
  if !mouse_bindings.is_empty(){
   self.mouse=unsafe{SetWindowsHookExW(WH_MOUSE_LL,Some(mouse_hook),GetModuleHandleW(ptr::null()),0)};
   if self.mouse.is_null(){let error=std::io::Error::last_os_error();for a in mouse_bindings.values(){conflicts.push(format!("{}: {error}",labels.get(&a.id).unwrap_or(&a.id)));}}
   else{registered.extend(mouse_bindings.values().map(|a|a.id.clone()));handled.extend(mouse_bindings.values().map(|a|a.id.clone()));MOUSE_STATE.with(|cell|cell.borrow_mut().entries=mouse_bindings);}
  }
  #[cfg(feature="tray-lifecycle-fixture")]
  if let Some(directory)=std::env::var_os("MONO_TRAY_FIXTURE_DIR").map(std::path::PathBuf::from){
   if std::env::current_exe().ok().and_then(|p|p.parent().map(std::path::Path::to_path_buf)).as_ref()==Some(&directory){
    let entries=self.keys.iter().map(|(id,reg)|json!({"id":id,"virtualKey":reg.key})).collect::<Vec<_>>();
    let _=std::fs::write(directory.join("global-shortcut-thread.json"),json!({"thread":unsafe{GetCurrentThreadId()},"keys":entries}).to_string());
   }
  }
  json!({"registered":registered,"handled":handled,"conflicts":conflicts})
 }
}
impl Drop for Native{fn drop(&mut self){self.clear();}}
enum Command{Replace(Vec<Value>,mpsc::SyncSender<Value>),Stop}
struct Worker{sender:mpsc::Sender<Command>,thread:u32,join:thread::JoinHandle<()>}
impl Worker{
 fn start(app:tauri::AppHandle)->Result<Self,String>{let(sender,receiver)=mpsc::channel();let(ready_tx,ready_rx)=mpsc::sync_channel(1);
  let join=thread::Builder::new().name("mono-global-shortcuts".into()).spawn(move||worker(app,receiver,ready_tx)).map_err(|e|e.to_string())?;
  let thread=ready_rx.recv_timeout(Duration::from_secs(3)).map_err(|e|e.to_string())?;Ok(Self{sender,thread,join})}
 fn wake(&self)->Result<(),String>{if unsafe{PostThreadMessageW(self.thread,WAKE,0,0)}!=0{Ok(())}else{Err(std::io::Error::last_os_error().to_string())}}
 fn replace(&self,bindings:Vec<Value>)->Result<Value,String>{let(tx,rx)=mpsc::sync_channel(1);self.sender.send(Command::Replace(bindings,tx)).map_err(|e|e.to_string())?;self.wake()?;rx.recv_timeout(Duration::from_secs(4)).map_err(|e|e.to_string())}
 fn stop(self){let _=self.sender.send(Command::Stop);let _=self.wake();let _=self.join.join();}
}
fn worker(app:tauri::AppHandle,commands:mpsc::Receiver<Command>,ready:mpsc::SyncSender<u32>){
 let mut msg:MSG=unsafe{std::mem::zeroed()};unsafe{PeekMessageW(&mut msg,ptr::null_mut(),0,0,PM_NOREMOVE);}
 if ready.send(unsafe{GetCurrentThreadId()}).is_err(){return;}
 let start=Instant::now();let now=||start.elapsed().as_millis() as u64;let mut native=Native::default();
 loop{
  while let Ok(command)=commands.try_recv(){match command{Command::Replace(bindings,reply)=>{let _=reply.send(native.replace(bindings));},Command::Stop=>return,}}
  let mut woke=false;
  while unsafe{PeekMessageW(&mut msg,ptr::null_mut(),0,0,PM_REMOVE)}!=0{
   match msg.message{WM_QUIT=>return,WM_HOTKEY=>{let id=msg.wParam as i32;if let Some(reg)=native.keys.get(&id){emit(&app,native.engine.press(id,&reg.group,desktop_focused(),now()));}},WAKE=>{woke=true;},_=>{unsafe{TranslateMessage(&msg);DispatchMessageW(&msg);}}}
  }
  emit(&app,MOUSE_STATE.with(|cell|std::mem::take(&mut cell.borrow_mut().completed)));
  emit(&app,native.engine.tick(now(),|id|native.keys.get(&id).is_some_and(|reg|key_down(reg.key))));
  if woke{continue;}
  // Idle is event-driven. Only a registered physical press needs periodic
  // release sampling; the worker sleeps between samples (no busy spin).
  unsafe{MsgWaitForMultipleObjectsEx(0,ptr::null(),native.engine.wait_ms(now()),QS_ALLINPUT,MWMO_INPUTAVAILABLE);}
 }
}
static WORKER:OnceLock<Mutex<Option<Worker>>>=OnceLock::new();
pub(crate) fn sync(app:&tauri::AppHandle,bindings:Vec<Value>,enabled:bool)->Result<Value,String>{
 let mut worker=WORKER.get_or_init(||Mutex::new(None)).lock().map_err(|_|"Global shortcut state unavailable")?;
 if !enabled||!bindings.iter().any(|b|b["global"]==true&&b["enabled"]!=false){if let Some(active)=worker.take(){active.stop();}return Ok(json!({"registered":[],"handled":[],"conflicts":[]}));}
 if worker.is_none(){*worker=Some(Worker::start(app.clone())?);}let result=worker.as_ref().unwrap().replace(bindings);if result.is_err(){if let Some(active)=worker.take(){active.stop();}}result
}
pub(super) fn shutdown(){if let Some(state)=WORKER.get(){if let Ok(mut worker)=state.lock(){if let Some(active)=worker.take(){active.stop();}}}}
#[cfg(test)]mod tests{use super::*;#[test]fn global_chords_validate_all_modes(){for trigger in ["keyboard","double","hold"]{assert!(validate("Ctrl+Right",trigger).is_ok());assert!(validate("Right",trigger).is_err());}assert!(validate("Ctrl+middle","mouse").is_ok());assert!(validate("back","mouse").is_ok());assert!(validate("Shift+forward","mouse").is_ok());assert!(validate("Ctrl+right","mouse").is_err());assert_eq!(keyboard("Ctrl+ArrowRight").unwrap(),keyboard("Ctrl+Right").unwrap());}}
