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

#[cfg(test)]
mod tests {
 use super::*;
 #[test]
 fn relevant_files_include_media_and_sidecars() {
  for path in ["song.FLAC","song.lrc","cover.png","new-folder"] {assert!(relevant(std::path::Path::new(path)));}
  assert!(!relevant(std::path::Path::new("notes.docx")));
 }
 #[test]
 fn changes_are_coalesced_and_disable_releases_watchers() {
  let path=std::env::temp_dir().join(format!("mono-watch-test-{}",uuid::Uuid::new_v4()));std::fs::create_dir(&path).unwrap();
  let key=path.to_string_lossy().to_string();let mut monitor=FolderMonitor::default();
  let initial=monitor.poll(vec![key.clone()],true);assert_eq!(initial["roots"][0]["watching"],true);
  std::fs::write(path.join("new-song.flac"),b"test").unwrap();
  let root=monitor.roots.get_mut(&key).unwrap();
  assert!(root.events.recv_timeout(Duration::from_secs(3)).is_ok(),"filesystem change must reach the watcher");
  while root.events.try_recv().is_ok() {}
  root.first=Some(Instant::now()-Duration::from_secs(2));root.last=root.first;
  assert_eq!(monitor.poll(vec![key.clone()],true)["changed"],json!([key.clone()]));
  assert_eq!(monitor.poll(vec![key.clone()],true)["changed"],json!([]));
  monitor.poll(vec![key],false);assert!(monitor.roots.is_empty());std::fs::remove_file(path.join("new-song.flac")).unwrap();std::fs::remove_dir(path).unwrap();
 }
}
