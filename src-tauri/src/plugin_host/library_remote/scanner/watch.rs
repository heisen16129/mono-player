use notify::{RecommendedWatcher, RecursiveMode, Watcher, EventKind};
use serde_json::{json,Value};
use std::{collections::{BTreeMap,BTreeSet},sync::mpsc::{self,Receiver},time::{Instant,Duration}};
use tauri::Manager;

#[derive(Default)]
pub(crate) struct FolderMonitor {
 roots:BTreeMap<String,Root>,
 pending:BTreeSet<String>,
 enabled:bool,
 running:bool,
}
struct Root { _watcher:Option<RecommendedWatcher>, events:Receiver<notify::Result<notify::Event>>, first:Option<Instant>,last:Option<Instant>,error:Option<String>,attached:Instant }
impl FolderMonitor {
 pub(crate) fn poll(&mut self,paths:Vec<String>,enabled:bool)->Value {
  self.roots.retain(|path,root|enabled && paths.contains(path) && !(root.error.is_some() && root.attached.elapsed()>=Duration::from_secs(30)));
  if enabled {for path in paths {
   if self.roots.contains_key(&path){continue;}
   let (send,events)=mpsc::sync_channel(1024);
   let watcher=notify::recommended_watcher(move |event|{let _=send.try_send(event);});
   let (watcher,error)=match watcher {
    Ok(mut watcher)=>{let error=watcher.watch(std::path::Path::new(&path),RecursiveMode::Recursive).err().map(|e|e.to_string());(Some(watcher),error)},
    Err(error)=>(None,Some(error.to_string())),
   };
   self.roots.insert(path,Root{_watcher:watcher,events,first:None,last:None,error,attached:Instant::now()});
  }}
  let now=Instant::now();let mut changed=Vec::new();
  for (path,root) in &mut self.roots {
   while let Ok(event)=root.events.try_recv(){match event {
    Ok(event) if !matches!(event.kind,EventKind::Access(_)) && (event.paths.is_empty() || event.paths.iter().any(|p|relevant(p)))=>{root.first.get_or_insert(now);root.last=Some(now);},
    Err(error)=>root.error=Some(error.to_string()),_=>{}
   }}
   if root.last.is_some_and(|last|now.duration_since(last)>=Duration::from_millis(1500)) || root.first.is_some_and(|first|now.duration_since(first)>=Duration::from_secs(20)) {
    changed.push(path.clone());root.first=None;root.last=None;
   }
  }
  json!({"roots":self.roots.iter().map(|(path,root)|json!({"path":path,"error":root.error,"watching":root.error.is_none()})).collect::<Vec<_>>(),"changed":changed})
 }

 pub(crate) fn configure(&mut self, paths:Vec<String>, enabled:bool)->(Value,bool) {
  self.enabled=enabled;
  self.pending.retain(|path|enabled && paths.contains(path));
  let mut snapshot=self.poll(paths,enabled);
  if let Some(changed)=snapshot["changed"].as_array_mut() {
   self.pending.extend(changed.iter().filter_map(Value::as_str).map(str::to_owned));
   *changed=std::mem::take(&mut self.pending).into_iter().map(Value::String).collect();
  }
  let start=enabled && !self.running;
  if start {self.running=true;}
  (snapshot,start)
 }
}

pub(crate) fn start_delivery(app:tauri::AppHandle) {
 tauri::async_runtime::spawn(async move {
  loop {
   tokio::time::sleep(Duration::from_millis(500)).await;
   let changed={
    let state=app.state::<super::batch::ScanBatchState>();
    let Ok(mut monitor)=state.monitor.lock() else {return;};
    if !monitor.enabled {monitor.running=false;return;}
    let paths=monitor.roots.keys().cloned().collect();
    let snapshot=monitor.poll(paths,true);
    let before=monitor.pending.len();
    monitor.pending.extend(snapshot["changed"].as_array().into_iter().flatten()
     .filter_map(Value::as_str).map(str::to_owned));
    before!=monitor.pending.len()
   };
   if changed {let _=crate::plugin_host::service_events::emit_library(&app,"foldersChanged");}
  }
 });
}
fn relevant(path:&std::path::Path)->bool {
 path.extension().and_then(|s|s.to_str()).map(|s|matches!(s.to_ascii_lowercase().as_str(),"mp3"|"flac"|"wav"|"m4a"|"aac"|"ogg"|"opus"|"ape"|"aiff"|"wma"|"lrc"|"yrc"|"qrc"|"krc"|"ttml"|"txt"|"jpg"|"jpeg"|"png"|"webp"|"gif")).unwrap_or(true)
}
