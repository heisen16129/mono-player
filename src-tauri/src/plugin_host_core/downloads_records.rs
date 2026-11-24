
use super::downloads::{busy, failure, record_id};
use crate::{
    download_records::control,
    database::downloads_domain,
    plugin_host::storage::{domain::{Domains},sqlite::{Control}},
    models::plugin_host::{ErrorCode, HostError, Request, Result},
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
const RECORDS: &[&str] = &["downloads.read", "downloads.records.write"];
const CANCEL: &[&str] = &[
    "downloads.read",
    "downloads.records.write",
    "downloads.control",
];
enum CancelGrant {
    Rejected(HostError),
    Finished,
}

pub(super) fn dispatch(app:&tauri::AppHandle,request:&Request,context:&crate::plugin_host::remote::native::CallContext<'_>)->Result<Value>{
    let binding=&context.access.consumer_binding;let deadline=context.deadline;
    let id = record_id(&request.params)?;
    let host = app.state::<HostState>();
    authorized_all(&host.lifecycle, binding, RECORDS, || context.check())?;
    let state = app.state::<AppState>();
    let _mutation = state.download_mutation.try_lock().map_err(|_| busy())?;
    let engine=app.state::<Domains>();
    let target=downloads_domain::prepare_clear(&engine,&id,&Control::from_remote(context))?;
    if let Some(run) = &target.run {
        authorized_all(&host.lifecycle, binding, CANCEL, || context.check())?;
        let grant_guard=context.guard();
        let grant_app = app.clone();
        let grant_binding = binding.clone();
        let grant_target = target.clone();
        let response = app.state::<DownloadWorkerState>().control_checked(
            run,
            "cancel",
            deadline.remaining(),
            move || {
                let host = grant_app.state::<HostState>();
                (||{
                    authorized_all(&host.lifecycle,&grant_binding,CANCEL,||grant_guard.check())?;
                    let guard=grant_guard.clone();
                    downloads_domain::current_run(&grant_app.state::<Domains>(),&grant_target,&Control::checked(deadline,move||guard.check()))
                })()
                .map_err(CancelGrant::Rejected)
                .and_then(|current| match current {
                    None => Err(CancelGrant::Finished),
                    Some(current) if Some(current.as_str()) == grant_target.run.as_deref() => {
                        Ok(())
                    }
                    _ => Err(CancelGrant::Rejected(failure(control::CHANGED.into()))),
                })
            },
        );
        match response {
            Ok(WorkerMessage::Response { ok: true, .. })
            | Err(RequestFailure::Authorization(CancelGrant::Finished)) => {}
            Ok(ref message) if crate::workers::download::inactive_control(message, run) => {}
            Err(RequestFailure::Authorization(CancelGrant::Rejected(error))) => return Err(error),
            Err(RequestFailure::Transport(_)) => {
                return Err(HostError::new(
                    ErrorCode::Conflict,
                    "下载取消响应不确定，请刷新状态后重试",
                ))
            }
            _ => {
                return Err(HostError::new(
                    ErrorCode::ServiceUnavailable,
                    "Download worker rejected cancellation",
                ))
            }
        }
    }
    authorized_all(&host.lifecycle,binding,RECORDS,||context.check())?;
    downloads_domain::commit_clear(&engine,&target,&Control::from_remote(context))?;
    let _ = crate::plugin_host::service_events::emit_download(
        app,
        &crate::downloads::DownloadQueueEvent {
            task_id: id,
            status: "removed".into(),
            progress: 0,
            file_path: None,
            lyrics_path: None,
            error: None,
        },
    );
    Ok(Value::Null)
}


