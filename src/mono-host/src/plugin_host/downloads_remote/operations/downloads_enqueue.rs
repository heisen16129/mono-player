
use crate::plugin_host::downloads_remote::operations::downloads::busy;
use crate::plugin_host::downloads_remote::repository::downloads_domain;
use crate::plugin_host::downloads_remote::models::download_record::PreparedDownload as Prepared;
use crate::plugin_host::downloads_remote::models::download_record::DownloadAdmission;
use crate::plugin_host::storage::domain::Domains;
use crate::plugin_host::storage::sqlite::Control;
use crate::plugin_host::downloads_remote::downloads::DownloadQueueEvent;
use crate::plugin_host::downloads_remote::downloads::DownloadTrackRequest;
use crate::plugin_host::downloads_remote::downloads::ResolvedDownloadTrackRequest;
use crate::models::plugin_host::ErrorCode;
use crate::models::plugin_host::HostError;
use crate::models::plugin_host::Result;
use crate::plugin_host::commands::HostState;
use crate::plugin_host::requests::authorized_all;
use crate::plugin_host::downloads_remote::state::DownloadState;
use crate::plugin_host::downloads_remote::worker::DownloadWorkerState;
use crate::plugin_host::downloads_remote::worker::RequestFailure;
use crate::workers::protocol::WorkerMessage;
use serde_json::Value;

const PERMISSIONS: &[&str] = &["downloads.read", "downloads.enqueue"];

pub(super) fn download_lease(app:&crate::context::HostContext)->Result<std::sync::Weak<std::sync::atomic::AtomicBool>>{
    let host=app.state::<HostState>();let life=host.lifecycle.lock().map_err(|_|busy())?;
    let registry=host.remote_services.lock().map_err(|_|busy())?;
    let binding=registry.rust_provider_binding("mono.download-host-service","mono.download-host-service").ok_or_else(||HostError::new(ErrorCode::ServiceUnavailable,"Download service is unavailable"))?;
    Ok(life.authorize(&binding.plugin_id,&binding.instance_id,None)?.lease())
}

pub fn enqueue_prepared(app:&crate::context::HostContext,request:DownloadTrackRequest,context:&crate::plugin_host::remote::native::CallContext<'_>,resolve:impl FnOnce(&crate::context::HostContext,&crate::plugin_host::remote::native::CallContext<'_>,&mut DownloadTrackRequest)->Result<(ResolvedDownloadTrackRequest,Option<crate::plugin_host::remote::media_cache::Asset>)> + Send + 'static)->Result<Value>{
    let binding=&context.access.consumer_binding;
    let _backend=download_lease(app)?;
    let host = app.state::<HostState>();
    authorized_all(&host.lifecycle, binding, PERMISSIONS, || context.check())?;
    let prepared=downloads_domain::prepare_enqueue(&app.state::<Domains>(),request,&Control::from_remote(context))?;
    let target = match prepared {
        Prepared::Existing(id) => {
            return authorized_all(&host.lifecycle, binding, PERMISSIONS, || {
                context.check()?;
                Ok(serde_json::json!({"taskId":id}))
            })
        }
        Prepared::New(target) => target,
    };
    let id = target.item.id.clone();
    let run = uuid::Uuid::new_v4().to_string();
    super::downloads_queue::schedule(app, context, PERMISSIONS, DownloadAdmission::New { target, run }, resolve)?;
    Ok(serde_json::json!({"taskId":id}))
}


pub fn send(
    app: &crate::context::HostContext,
    context: &crate::plugin_host::remote::native::CallContext<'_>,
    permissions: &'static [&'static str],
    item:crate::plugin_host::downloads_remote::models::download_record::DownloadRecord,
    run:String,
    resolved: ResolvedDownloadTrackRequest,
    media:Option<crate::plugin_host::remote::media_cache::Asset>,
) -> Result<()> {

    let binding=&context.access.consumer_binding;let deadline=context.deadline;
    let backend=download_lease(app)?;
    let grant_guard=context.guard();
    let grant_app = app.clone();
    let grant_binding = binding.clone();
    let ready_run=run.clone();
    let response = app.state::<DownloadWorkerState>().enqueue_media_checked(
        run.clone(),
        resolved,
        false,
        deadline.remaining(),
        media,
        move || {
            if !backend.upgrade().is_some_and(|lease|lease.load(std::sync::atomic::Ordering::Acquire)){return Err(HostError::new(ErrorCode::PluginDisabled,"Download service has stopped"));}
            let host = grant_app.state::<HostState>();
            let state=grant_app.state::<DownloadState>();
            let _mutation=state.download_mutation.try_lock().map_err(|_|busy())?;
            authorized_all(&host.lifecycle,&grant_binding,permissions,||grant_guard.check())?;
            let guard=grant_guard.clone();
            downloads_domain::ready(&grant_app.state::<Domains>(),item,&ready_run,&Control::checked(deadline,move||guard.check()))
        },
    );
    let result = match response {
        Ok(WorkerMessage::Response { ok: true, .. }) => Ok(()),
        Err(RequestFailure::Authorization(error)) => Err(error),
        _ => Err(HostError::new(
            ErrorCode::Conflict,
            "下载入队响应不确定，请刷新状态后重试",
        )),
    };
    if let Err(error) = result {
        crate::plugin_host::downloads_remote::download_records::handle_event(
            app,
            DownloadQueueEvent {
                task_id: run,
                status: "failed".into(),
                progress: 0,
                file_path: None,
                lyrics_path: None,
                error: Some(error.message.clone()),
            },
        );
        return Err(error);
    }
    Ok(())
}


