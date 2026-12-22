use super::batch::{self,ScanBatchProgress,ScanBatchState};
use crate::{models::plugin_host::{ErrorCode,HostError,Result},plugin_host::{commands::HostState,gateway::Binding,requests::{authorized_all,authorized_instance}},workers::scanner::ScanWorkerState};
use std::{path::{Path,PathBuf},sync::{Arc,Weak,atomic::{AtomicBool,Ordering}},time::{Duration,Instant}};
use tauri::{AppHandle,Manager};

#[derive(Clone)]
pub(crate) struct ScanJob {
    id:String,binding:Binding,owner:Weak<AtomicBool>,provider:Weak<AtomicBool>,cancel:Arc<AtomicBool>,expires:Instant,
    status:&'static str,error:Option<String>,
    scan_revision: Option<u64>,
    permissions: &'static [&'static str],
}
impl ScanJob {
    fn cancel_owned(&self,binding:&Binding,id:&str)->Result<bool>{
        if !self.owns(binding,id){return Err(HostError::new(ErrorCode::NotFound,"Scan task is not owned by this instance"));}
        let running=self.status=="running";if running{self.cancel.store(true,Ordering::Release);}Ok(running)
    }
    fn canceled(&self)->bool {self.cancel.load(Ordering::Acquire) || [&self.owner,&self.provider].iter().any(|lease|!lease.upgrade().is_some_and(|lease|lease.load(Ordering::Acquire)))}
    fn active(&self)->bool {!self.canceled() && Instant::now()<self.expires}
    fn check(&self)->Result<()> {if self.active(){Ok(())}else{Err(HostError::new(ErrorCode::PluginDisabled,"Scan canceled or owner revoked"))}}
    fn owns(&self,binding:&Binding,id:&str)->bool {self.id==id && self.binding.plugin_id==binding.plugin_id && self.binding.instance_id==binding.instance_id && self.binding.revision==binding.revision}
}
use crate::plugin_host::library_remote::models::scan::ScanOutcome;
fn unavailable()->HostError {HostError::new(ErrorCode::ServiceUnavailable,"Scan state is unavailable")}
fn failure(error:String)->HostError {HostError::new(ErrorCode::ServiceUnavailable,error)}

// Registration and filesystem checks are preparation, outside lifecycle locks.
fn prepare(app:&AppHandle,paths:Vec<String>)->Result<Vec<(String,PathBuf)>> {
    if paths.is_empty() || paths.len()>64 || paths.iter().any(|path|path.len()>32768) {return Err(HostError::invalid("Scan requires 1 to 64 directories"));}
    let paths=crate::plugin_host::library_remote::library_directories::normalize(paths).map_err(HostError::invalid)?;
    if paths.is_empty(){return Err(HostError::invalid("Scan directories are empty"));}
    let directories=crate::plugin_host::library_remote::library_directories::read_paths(app).map_err(failure)?;
    paths.into_iter().map(|path|{
        let key=crate::plugin_host::library_remote::repository::track_mapping::normalized_track_path(&path).trim_end_matches('/').to_owned();
        if !directories.iter().any(|directory|crate::plugin_host::library_remote::repository::track_mapping::normalized_track_path(directory).trim_end_matches('/')==key){return Err(HostError::invalid("Scan directory must be registered first"));}
        let canonical=crate::plugin_host::storage_files::local::canonicalize(&path).map_err(|_|HostError::invalid("Scan directory is unavailable"))?;
        if !crate::plugin_host::storage_files::local::is_dir(&canonical){return Err(HostError::invalid("Scan target is not a directory"));}
        Ok((path,canonical))
    }).collect()
}
const SCAN_PERMISSIONS: &[&str] = &["library.scan.read","library.scan.write"];

pub(crate) fn start(app:&AppHandle,context:&crate::plugin_host::remote::native::CallContext<'_>,paths:Vec<String>)->Result<serde_json::Value> {
    let host = app.state::<HostState>();
    authorized_all(&host.lifecycle,&context.access.consumer_binding,SCAN_PERMISSIONS,||context.check())?;
    let paths = prepare(app,paths)?;
    start_job(app,context.access,SCAN_PERMISSIONS,paths,None,&||context.check())
}

/// A new root is registered only from a native selection issued to this activation.
pub(crate) fn start_selected(app: &AppHandle, context: &crate::plugin_host::remote::native::CallContext<'_>, id: &str) -> Result<serde_json::Value> {
    const PERMISSIONS: &[&str] = &["library.scan.read", "library.scan.write", "files.select"];
    let access = context.access;
    let host = app.state::<HostState>();
    authorized_all(&host.lifecycle,&access.consumer_binding,PERMISSIONS,||context.check())?;
    let path = host.file_targets.lock().map_err(|_| unavailable())?.selected_directory(id, &access.consumer_binding)?;
    let normalized = crate::plugin_host::library_remote::library_directories::normalize(vec![path]).map_err(HostError::invalid)?;
    let path = normalized.into_iter().next().ok_or_else(||HostError::invalid("Selected folder is empty"))?;
    let canonical = crate::plugin_host::storage_files::local::canonicalize(&path)
        .map_err(|_|HostError::invalid("Selected folder is unavailable"))?;
    if !crate::plugin_host::storage_files::local::is_dir(&canonical){return Err(HostError::invalid("Selected path is not a directory"));}
    start_job(app,access,PERMISSIONS,vec![(path.clone(),canonical)],Some(&path),&||context.check())
}

fn start_job(app: &AppHandle, access: &crate::plugin_host::remote::access::Access, permissions: &'static [&'static str],
    paths: Vec<(String, PathBuf)>, picked: Option<&str>, check: &dyn Fn() -> Result<()>) -> Result<serde_json::Value> {
    let binding=&access.consumer_binding;
    let host=app.state::<HostState>();
    let state=app.state::<ScanBatchState>();
    let mut directory_added=false;
    let job={
        let mut progress=state.progress.lock().map_err(|_|unavailable())?;
        let mut current=state.job.lock().map_err(|_|unavailable())?;
        if progress.running {return Err(HostError::new(ErrorCode::Conflict,"A music scan is already running"));}
        if let Some(path) = picked {
            if let Some(prepared) = crate::plugin_host::library_remote::library_directories::prepare_picked(app,path).map_err(failure)? {
                authorized_all(&host.lifecycle,binding,permissions,check)?;
                let guard = access.clone();
                let control = crate::plugin_host::storage::sqlite::Control::checked(
                    crate::plugin_host::requests::Deadline::after(Duration::from_secs(15)), move || guard.check());
                crate::plugin_host::library_remote::repository::library_domain::replace_directories(
                    &app.state::<crate::plugin_host::storage::domain::Domains>(),prepared,&control)?;
                directory_added=true;
            }
        } else {
            let directories=crate::plugin_host::library_remote::library_directories::read_paths(app).map_err(failure)?;
            for (path,_) in &paths {
                let key=crate::plugin_host::library_remote::repository::track_mapping::normalized_track_path(path).trim_end_matches('/').to_owned();
                if !directories.iter().any(|directory|crate::plugin_host::library_remote::repository::track_mapping::normalized_track_path(directory).trim_end_matches('/')==key){return Err(HostError::invalid("Scan directory registration changed"));}
            }
        }
        authorized_instance(&host.lifecycle,binding,permissions,|instance|{
            check()?;
            let job=ScanJob{id:uuid::Uuid::new_v4().to_string(),binding:binding.clone(),owner:instance.lease(),provider:access.provider_lease(),cancel:Arc::new(AtomicBool::new(false)),expires:Instant::now()+Duration::from_secs(2*60*60),status:"running",error:None,scan_revision:None,permissions};
            *progress=ScanBatchProgress{running:true,total_folders:paths.len(),..Default::default()};
            *current=Some(job.clone());Ok(job)
        })?
    };
    if directory_added {
        let _ = crate::plugin_host::service_events::emit_library(app,"changed");
        let _ = crate::plugin_host::service_events::emit_library(app,"foldersChanged");
    }
    let started = Instant::now();
    super::super::super::runtime_log::write("info", "library-scan", format_args!("[library-scan] Started scan {} ({} folders)", job.id, paths.len()));
    batch::publish(app,true);
    let id=job.id.clone();let app=app.clone();
    tauri::async_runtime::spawn_blocking(move ||{
        let result=std::panic::catch_unwind(std::panic::AssertUnwindSafe(||run(&app,&job,paths)))
            .unwrap_or_else(|_|Err(HostError::new(ErrorCode::Internal,"Scan worker failed")));
        finish(&app,&job,result,started);
    });
    Ok(serde_json::json!({"jobId":id}))
}
pub(crate) fn outcome(app:&AppHandle,context:&crate::plugin_host::remote::native::CallContext<'_>,id:&str,cancel:bool)->Result<serde_json::Value> {
    let binding=&context.access.consumer_binding;
    let state=app.state::<ScanBatchState>();let host=app.state::<HostState>();
    let value={
        let mut progress=state.progress.lock().map_err(|_|unavailable())?;
        let current=state.job.lock().map_err(|_|unavailable())?;
        let job=current.as_ref().filter(|job|job.owns(binding,id)).ok_or_else(||HostError::new(ErrorCode::NotFound,"Scan task is not owned by this instance"))?;
        let permissions:&[&str]=if cancel{&["library.scan.read","library.scan.control"]}else{&["library.scan.read"]};
        authorized_all(&host.lifecycle,binding,permissions,||{
            context.check()?;
            if cancel {
                let running=job.cancel_owned(binding,id)?;
                if running{progress.canceling=true;}
                Ok(serde_json::json!(running))
            } else {serde_json::to_value(ScanOutcome{job_id:job.id.clone(),status:job.status,error:job.error.clone(),scan_revision:job.scan_revision}).map_err(|_|unavailable())}
        })?
    };
    if cancel {batch::publish(app,true);}
    Ok(value)
}
fn run(app:&AppHandle,job:&ScanJob,paths:Vec<(String,PathBuf)>)->Result<()> {
    let host=app.state::<HostState>();let state=app.state::<ScanBatchState>();
    for (path,canonical) in paths {
        job.check()?;
        {let mut progress=state.progress.lock().map_err(|_|unavailable())?;progress.current_folder=path.clone();progress.scanned_tracks=0;}
        batch::publish(app,true);
        let mut tracks=Vec::new();let worker=app.state::<ScanWorkerState>();let owner=job.clone();
        let cache_root=app.state::<crate::plugin_host::playback_remote::player::PlayerState>().cache_dir();
        let db=app.state::<crate::plugin_host::storage::domain::Domains>();
        worker.run_scan_while(path.clone(),&cache_root,|track|{
            job.check().map_err(|error|error.message)?;
            if tracks.len()>=100_000{return Err("Scan directory exceeds 100000 tracks".into());}
            let resolved=crate::plugin_host::storage_files::local::canonicalize(&track.track.path).map_err(|error|error.to_string())?;
            if !resolved.starts_with(&canonical){return Err("Scanned file escaped its directory".into());}
            authorized_all(&host.lifecycle,&job.binding,job.permissions,||job.check()).map_err(|error|error.message)?;
            job.check().map_err(|error|error.message)?;
            tracks.push(track);
            batch::track_scanned(app);Ok(())
        },move ||owner.active()).map_err(failure)?;
        let scanned = tracks.len();
        // A disconnected drive must not turn an empty enumeration into removals.
        std::fs::read_dir(&canonical).map_err(|_|failure("Scan directory became unavailable; library unchanged".into()))?;
        authorized_all(&host.lifecycle,&job.binding,job.permissions,||job.check())?;
        let changes = crate::plugin_host::library_remote::repository::library_domain::commit_scan(
            &db, crate::models::sqlite_domain::ScanCommit {
                root: Path::new(&path).to_owned(), scan_id: job.id.clone(), tracks,
            }, &scan_control(job))?;
        let changed = changes.changed();
        let queue_update = if changes.removed.is_empty() { Ok(()) } else {
            crate::plugin_host::playback_remote::player::remove_library_queue_sources(app, changes.removed).map(|_| ())
        };
        if changed {
            let revision = state.change_revision.fetch_add(1, Ordering::Relaxed) + 1;
            if let Some(current) = state.job.lock().map_err(|_| unavailable())?.as_mut() {
                current.scan_revision = Some(revision);
            }
            crate::plugin_host::library_remote::emit(app, "changed", &serde_json::json!({ "scanRevision": revision }));
        }
        super::super::super::runtime_log::write("info", "library-scan", format_args!("[library-scan] Scanned {path}: {scanned} tracks"));
        state.progress.lock().map_err(|_|unavailable())?.completed_folders+=1;
        batch::publish(app,true);
        queue_update.map_err(|error|failure(format!("Scan committed; queue refresh failed: {error}")))?;
    }
    Ok(())
}
fn scan_control(job: &ScanJob) -> crate::plugin_host::storage::sqlite::Control {
    let guard=job.clone();
    crate::plugin_host::storage::sqlite::Control::checked(crate::plugin_host::requests::Deadline::after(job.expires.saturating_duration_since(Instant::now())),move||guard.check())
}
fn finish(app:&AppHandle,job:&ScanJob,result:Result<()>,started:Instant) {
    let state=app.state::<ScanBatchState>();
    let (progress, outcome) = {
        let (Ok(mut progress), Ok(mut current)) = (state.progress.lock(), state.job.lock()) else { return; };
        let Some(current) = current.as_mut().filter(|current| current.id == job.id) else { return; };
        current.status=if job.canceled(){"canceled"}else if Instant::now()>=job.expires || result.is_err(){"failed"}else{"completed"};
        current.error=if Instant::now()>=job.expires{Some("Scan task deadline exceeded".into())}else{result.err().map(|error|error.message)};
        progress.running=false;progress.canceling=false;
        (progress.clone(), ScanOutcome { job_id: current.id.clone(), status: current.status, error: current.error.clone(), scan_revision: current.scan_revision })
    };
    let level = if outcome.status == "failed" { "error" } else if outcome.status == "canceled" { "warn" } else { "info" };
    super::super::super::runtime_log::write(level, "library-scan", format_args!(
        "[library-scan] Scan {} {} in {} ms{}",
        job.id, outcome.status, started.elapsed().as_millis(),
        outcome.error.as_ref().map(|error| format!(": {error}")).unwrap_or_default(),
    ));
    crate::plugin_host::library_remote::emit_scan_progress(app, &progress, Some(&outcome));
}


