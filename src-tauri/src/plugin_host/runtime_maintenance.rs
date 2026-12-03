use super::{remote::registry::Registry,node_runtime::service::Service};
use std::{sync::{Arc,Mutex},thread,time::Duration};

// Weak references let HostState release its processes without a background
// task keeping the application state alive. No application handle is captured.
pub(crate) fn start(node:&Arc<Service>,registry:&Arc<Mutex<Registry>>,calls:&Arc<super::remote::calls::Calls>,media_cache:&Arc<super::remote::media_cache::Cache>){
 let node=Arc::downgrade(node);let registry=Arc::downgrade(registry);let calls=Arc::downgrade(calls);let media_cache=Arc::downgrade(media_cache);
 thread::spawn(move||loop{
  let Some(node)=node.upgrade() else{break;};let _=node.reap();drop(node);
  let Some(registry)=registry.upgrade() else{break;};if let Ok(mut registry)=registry.lock(){registry.prune();}drop(registry);
  let Some(calls)=calls.upgrade() else{break;};calls.prune();drop(calls);
  let Some(media_cache)=media_cache.upgrade() else{break;};let _=media_cache.reap();drop(media_cache);
  thread::sleep(Duration::from_millis(250));
 });
}

pub(crate) fn shutdown(app:&tauri::AppHandle){
 use tauri::Manager;
 if let Some(state)=app.try_state::<crate::plugin_host::commands::HostState>(){
  state.node_runtime.begin_shutdown();state.node_runtime.shutdown();
  #[cfg(any(windows,target_os="linux",target_os="macos"))]
  state.subprocess.shutdown();state.media_cache.shutdown();}
}

#[cfg(any(windows,target_os="linux",target_os="macos"))]
pub(crate) fn start_subprocess(service:&Arc<super::subprocess::service::Service>) {
 let service=Arc::downgrade(service);
 thread::spawn(move||loop {
  let Some(service)=service.upgrade()else{break;};service.tick();drop(service);
  thread::sleep(Duration::from_millis(250));
 });
}
