use crate::{models::plugin_host::{ErrorCode, HostError, Result}, plugin_host::commands::HostState};
use notify::{RecommendedWatcher, RecursiveMode, Watcher};
use std::{sync::{Arc, atomic::{AtomicBool, Ordering}, mpsc}, time::Duration};
use tauri::Manager;

pub(crate) struct Subscription {
    _watcher: RecommendedWatcher,
    stopped: Arc<AtomicBool>,
}
impl Drop for Subscription {
    fn drop(&mut self) { self.stopped.store(true, Ordering::Release); }
}
fn unavailable(error: impl std::fmt::Display) -> HostError {
    HostError::new(ErrorCode::ServiceUnavailable, format!("Profile watcher: {error}"))
}

pub(crate) fn start(app:&tauri::AppHandle,state:&HostState)->Result<()> {
    let mut subscription=state.profile_watch.lock().map_err(unavailable)?;
    if subscription.is_some(){return Ok(());}
    let app_data=crate::paths::data(app.path()).map_err(unavailable)?;
    let catalog = super::ProfileCatalog::new(app_data.clone());
    let name = state.active_profile.lock().map_err(unavailable)?.current(&catalog)?;
    let root = app_data.join("profiles").join(name);
    // Establish the same storage-owned root used by profile reads and writes.
    let _files = crate::plugin_host::storage_files::TaskFiles::new(root.clone()).map_err(unavailable)?;
    let (send, receive) = mpsc::sync_channel(1);
    let mut watcher = notify::recommended_watcher(move |result: notify::Result<notify::Event>| {
        match result {
            Ok(event) if !matches!(event.kind, notify::EventKind::Access(_)) => {
                if matches!(event.kind, notify::EventKind::Remove(notify::event::RemoveKind::Folder)) || event.paths.iter().any(|path| path.is_dir() || matches!(path.extension().and_then(|v|v.to_str()), Some("json" | "yaml" | "yml"))) {
                    let _ = send.try_send(());
                }
            }
            Err(error) => eprintln!("[hmr] file watcher failed: {error}"),
            _ => {}
        }
    }).map_err(unavailable)?;
    watcher.watch(&root, RecursiveMode::Recursive).map_err(unavailable)?;
    let stopped = Arc::new(AtomicBool::new(false));
    let stop = stopped.clone();
    let app=app.clone();
    std::thread::Builder::new().name("mono-hmr".into()).spawn(move || {
        while !stop.load(Ordering::Acquire) {
            match receive.recv_timeout(Duration::from_millis(200)) {
                Ok(()) => {
                    // Coalesce editor save/rename bursts, with a bounded delay.
                    std::thread::sleep(Duration::from_millis(150));
                    while receive.try_recv().is_ok() {}
                    if !stop.load(Ordering::Acquire) { crate::plugin_host::plugin_manager_service::emit(&app,"profileChanged",serde_json::Value::Null); }
                }
                Err(mpsc::RecvTimeoutError::Timeout) => {}
                Err(mpsc::RecvTimeoutError::Disconnected) => break,
            }
        }
    }).map_err(unavailable)?;
    *subscription=Some(Subscription { _watcher: watcher, stopped });
    Ok(())
}
