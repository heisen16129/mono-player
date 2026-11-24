
use super::downloads::busy;
use crate::{
    database::downloads_domain,
    models::download_record::{PreparedDownload as Prepared,DownloadAdmission},
    plugin_host::storage::{domain::{Domains},sqlite::{Control}},
    downloads::{DownloadQueueEvent, DownloadTrackRequest, ResolvedDownloadTrackRequest},
    models::plugin_host::{ErrorCode, HostError, Result},
    plugin_host::{
        commands::HostState,
        requests::authorized_all,
    },
    state::AppState,
    workers::{
        download::{DownloadWorkerState, RequestFailure},
        protocol::WorkerMessage,
    },
};
use serde_json::Value;
use tauri::Manager;
const PERMISSIONS: &[&str] = &["downloads.read", "downloads.enqueue"];

fn download_lease(app:&tauri::AppHandle)->Result<std::sync::Weak<std::sync::atomic::AtomicBool>>{
    let host=app.state::<HostState>();let life=host.lifecycle.lock().map_err(|_|busy())?;
    let registry=host.remote_services.lock().map_err(|_|busy())?;
    let binding=registry.rust_provider_binding("mono.download-backend","mono.download-tasks").ok_or_else(||HostError::new(ErrorCode::ServiceUnavailable,"Download service is unavailable"))?;
    Ok(life.authorize(&binding.plugin_id,&binding.instance_id,None)?.lease())
}

pub(crate) fn enqueue_prepared(app:&tauri::AppHandle,request:DownloadTrackRequest,context:&crate::plugin_host::remote::native::CallContext<'_>,resolve:impl FnOnce(&mut DownloadTrackRequest)->Result<(ResolvedDownloadTrackRequest,Option<crate::plugin_host::remote::media_cache::Asset>)>)->Result<Value>{
    let binding=&context.access.consumer_binding;
    let _backend=download_lease(app)?;
    let host = app.state::<HostState>();
    authorized_all(&host.lifecycle, binding, PERMISSIONS, || context.check())?;
    let prepared=downloads_domain::prepare_enqueue(&app.state::<Domains>(),request,&Control::from_remote(context))?;
    let mut target = match prepared {
        Prepared::Existing(id) => {
            return authorized_all(&host.lifecycle, binding, PERMISSIONS, || {
                context.check()?;
                Ok(serde_json::json!({"taskId":id}))
            })
        }
        Prepared::New(target) => target,
    };
    let id = target.item.id.clone();
    let request=target.item.download_request.as_mut().ok_or_else(||HostError::invalid("Missing download request"))?;
    let (resolved,media)=resolve(request)?;
    target.item.title=resolved.title.clone();target.item.artist=resolved.artist.clone();target.item.album=resolved.album.clone();target.item.duration=resolved.duration;target.item.artwork=resolved.artwork.clone();
    let run = uuid::Uuid::new_v4().to_string();
    send(
        app,
        context,
        PERMISSIONS,
        DownloadAdmission::New{target,run},
        resolved,
        media,
    )?;
    authorized_all(&host.lifecycle, binding, PERMISSIONS, || {
        context.check()?;
        Ok(serde_json::json!({"taskId":id}))
    })
}

pub(super) fn send(
    app: &tauri::AppHandle,
    context: &crate::plugin_host::remote::native::CallContext<'_>,
    permissions: &'static [&'static str],
    admission:DownloadAdmission,
    resolved: ResolvedDownloadTrackRequest,
    media:Option<crate::plugin_host::remote::media_cache::Asset>,
) -> Result<()> {
    let run=admission.run().to_owned();
    let binding=&context.access.consumer_binding;let deadline=context.deadline;
    let backend=download_lease(app)?;
    let grant_guard=context.guard();
    let grant_app = app.clone();
    let grant_binding = binding.clone();
    let response = app.state::<DownloadWorkerState>().enqueue_media_checked(
        run.clone(),
        resolved,
        false,
        deadline.remaining(),
        media,
        move || {
            if !backend.upgrade().is_some_and(|lease|lease.load(std::sync::atomic::Ordering::Acquire)){return Err(HostError::new(ErrorCode::PluginDisabled,"Download service has stopped"));}
            let host = grant_app.state::<HostState>();
            let state=grant_app.state::<AppState>();
            let _mutation=state.download_mutation.try_lock().map_err(|_|busy())?;
            authorized_all(&host.lifecycle,&grant_binding,permissions,||grant_guard.check())?;
            let guard=grant_guard.clone();
            downloads_domain::admit(&grant_app.state::<Domains>(),admission,&Control::checked(deadline,move||guard.check()))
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
        crate::download_records::handle_event(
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


