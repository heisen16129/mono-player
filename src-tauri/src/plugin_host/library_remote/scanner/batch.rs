use std::sync::{Arc, Mutex};
use std::sync::atomic::{AtomicBool, AtomicU64};
use std::time::{Duration,Instant};
use tauri::{AppHandle, Manager};

pub(crate) use crate::plugin_host::library_remote::models::scan::ScanProgress as ScanBatchProgress;
#[derive(Clone,Default)]
pub(crate) struct ScanBatchState {
    pub(crate) monitor:Arc<Mutex<super::watch::FolderMonitor>>,
    pub(super) progress:Arc<Mutex<ScanBatchProgress>>,
    last_publish:Arc<Mutex<Option<Instant>>>,
    pub(super) job:Arc<Mutex<Option<super::jobs::ScanJob>>>,
    pub(super) change_revision: Arc<AtomicU64>,
    pub(crate) picker_open: Arc<AtomicBool>,
}

impl ScanBatchState {
    fn should_publish(&self,now:Instant,force:bool)->bool{
        let Ok(mut previous)=self.last_publish.lock()else{return false;};
        if !force && previous.is_some_and(|previous|now.saturating_duration_since(previous)<Duration::from_millis(100)){return false;}
        *previous=Some(now);true
    }
    pub(crate) fn snapshot(&self)->Result<ScanBatchProgress,String>{
        self.progress.lock().map(|progress|progress.clone()).map_err(|error|error.to_string())
    }
    pub(crate) fn idle(&self)->Result<std::sync::MutexGuard<'_,ScanBatchProgress>,String> {
        let progress=self.progress.lock().map_err(|error|error.to_string())?;
        if progress.running{return Err("扫描期间不能修改曲库目录，请等待扫描完成或取消扫描".into());}Ok(progress)
    }


}

pub(crate) fn publish(app: &AppHandle,force:bool) {
    let state=app.state::<ScanBatchState>();
    if !state.should_publish(Instant::now(),force){return;}
    if let Ok(progress) = state.snapshot() {
        crate::plugin_host::library_remote::emit_scan_progress(app, &progress, None);
    }
}

pub(super) fn track_scanned(app: &AppHandle) {
    if let Ok(mut progress) = app.state::<ScanBatchState>().progress.lock() {
        progress.scanned_tracks += 1;
    }
    publish(app,false);
}


