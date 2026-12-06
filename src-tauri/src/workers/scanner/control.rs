use crate::{models::sqlite_domain::ScannedTrack,workers::{manager::WorkerProcess,protocol::{methods,WorkerMessage,WorkerRequest},SCAN_WORKER_FLAG}};
use serde_json::json;
use std::{sync::{Arc,Mutex},time::Duration};

#[derive(Clone)]
pub(crate) struct ScanWorkerState {
    inner: Arc<ScanWorkerInner>,
    subprocess:Arc<crate::plugin_host::subprocess::service::Service>,
}

#[derive(Default)]
struct ScanWorkerInner {
    current_task: Mutex<Option<ScanTaskHandle>>,
}

use super::process::{ScanTaskHandle,ProcessWatch};

struct CurrentTask<'a>(&'a ScanWorkerState,u32);
impl Drop for CurrentTask<'_> {fn drop(&mut self){self.0.clear_current_task(self.1);}}

impl ScanWorkerState {
    pub(crate) fn new(subprocess:Arc<crate::plugin_host::subprocess::service::Service>)->Self{Self{inner:Arc::default(),subprocess}}
    pub(crate) fn run_scan_while<F,A>(&self,path:String,cache_root:&std::path::Path,mut on_track:F,active:A)->Result<(),String>
    where F:FnMut(ScannedTrack)->Result<(),String>, A:Fn()->bool+Send+Sync+'static {
        let active=Arc::new(active);
        if !active(){return Err("Scan canceled.".into());}
        let mut worker = WorkerProcess::spawn_current_exe_timed(&self.subprocess,"scan", SCAN_WORKER_FLAG, &[],Duration::from_secs(30*60))?;
        let pid = worker.id();
        let handle=ScanTaskHandle::new(&worker);
        self.register_current_task(handle.clone())?;
        let _task=CurrentTask(self,pid);
        let allowed=Arc::clone(&active);
        let _monitor=ProcessWatch::new(handle,move ||allowed());
        let result = run_scan_with_worker(&mut worker, path, cache_root, |track| {
            if !active() {
                return Err("Scan canceled.".to_string());
            }
            on_track(track)
        });
        match result {
            _ if !active() => {
                Err("Scan canceled.".to_string())
            }
            result => result,
        }
    }

    fn register_current_task(&self, task: ScanTaskHandle) -> Result<(), String> {
        let mut current = self
            .inner
            .current_task
            .lock()
            .map_err(|err| err.to_string())?;
        if current.is_some() {
            return Err("A music scan is already running.".to_string());
        }
        *current = Some(task);
        Ok(())
    }

    fn clear_current_task(&self, pid: u32) {
        if let Ok(mut current) = self.inner.current_task.lock() {
            if current.as_ref().map(|task| task.pid) == Some(pid) {
                *current = None;
            }
        }
    }
}

fn run_scan_with_worker<F>(
    worker: &mut WorkerProcess,
    path: String,
    cache_root: &std::path::Path,
    mut on_track: F,
) -> Result<(), String>
where
    F: FnMut(ScannedTrack) -> Result<(), String>,
{
    let request = WorkerRequest {
        id: "scan-music-dir".to_string(),
        method: methods::SCAN_MUSIC_DIR.to_string(),
        payload: json!({ "path": path, "cache_root": cache_root }),
    };

    worker.send_request_timed(&request,Duration::from_secs(5))?;
    match worker.receive_response(&request.id, |message| {
        let WorkerMessage::Event { name, payload } = message else {
            return Ok(());
        };
        if name != methods::SCAN_TRACK {
            return Ok(());
        }
        let track = serde_json::from_value::<ScannedTrack>(payload).map_err(|err| err.to_string())?;
        on_track(track)
    })? {
        WorkerMessage::Response { ok: true, .. } => Ok(()),
        WorkerMessage::Response {
            error: Some(error), ..
        } => Err(error),
        message => Err(format!("unexpected scan worker response: {message:?}")),
    }
}



