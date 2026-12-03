
use crate::plugin_host::downloads_remote::operations::downloads::{busy, failure, record_id as parse};
use crate::plugin_host::downloads_remote::download_records::control;
use crate::plugin_host::downloads_remote::repository::downloads_domain;
use crate::plugin_host::downloads_remote::models::download_record::DownloadControlAction as Action;
use crate::plugin_host::storage::domain::Domains;
use crate::plugin_host::storage::sqlite::Control;
use crate::models::plugin_host::ErrorCode;
use crate::models::plugin_host::HostError;
use crate::models::plugin_host::Request;
use crate::models::plugin_host::Result;
use crate::plugin_host::commands::HostState;
use crate::plugin_host::requests::authorized_all;
use crate::plugin_host::downloads_remote::state::DownloadState;
use crate::plugin_host::downloads_remote::worker::DownloadWorkerState;
use crate::plugin_host::downloads_remote::worker::RequestFailure;
use crate::workers::protocol::WorkerMessage;
use serde_json::Value;
use tauri::Manager;
const PERMISSIONS: &[&str] = &["downloads.read", "downloads.control"];

pub(crate) fn dispatch(app:&tauri::AppHandle,request:&Request,context:&crate::plugin_host::remote::native::CallContext<'_>)->Result<Value>{
    let binding=&context.access.consumer_binding;let deadline=context.deadline;
    let id = parse(&request.params)?;
    let control_action=if request.method=="downloads.resume"{Action::Resume}else{Action::Pause};
    let action=control_action.worker_action();
    let host = app.state::<HostState>();
    authorized_all(&host.lifecycle, binding, PERMISSIONS, || context.check())?;
    let state = app.state::<DownloadState>();
    let _mutation = state.download_mutation.try_lock().map_err(|_| busy())?;
    let engine=app.state::<Domains>();
    let target=downloads_domain::prepare_control(&engine,&id,control_action,&Control::from_remote(context))?;
    let grant_guard=context.guard();
    let grant_app = app.clone();
    let grant_binding = binding.clone();
    let grant_target = target.clone();
    let response = app
        .state::<DownloadWorkerState>()
        .control_checked(&target.run, action, deadline.remaining(), move || {
            let host = grant_app.state::<HostState>();
            authorized_all(&host.lifecycle,&grant_binding,PERMISSIONS,||grant_guard.check())?;
            let guard=grant_guard.clone();
            downloads_domain::check_control(&grant_app.state::<Domains>(),&grant_target,control_action,&Control::checked(deadline,move||guard.check()))
        })
        .map_err(|error| match error {
            RequestFailure::Authorization(error) => error,
            RequestFailure::Transport(_) => {
                HostError::new(ErrorCode::Conflict, "下载控制响应不确定，请刷新状态后重试")
            }
        })?;
    if crate::plugin_host::downloads_remote::worker::inactive_control(&response, &target.run) {
        // A host-owned source may still be resolving. Its admission into the
        // child is serialized with this pending-state commit by the same gate.
        authorized_all(&host.lifecycle,binding,PERMISSIONS,||context.check())?;
        let item=downloads_domain::commit_control(&engine,&target,control_action,&Control::from_remote(context))?;
        control::publish(app, item);
    } else if !matches!(response, WorkerMessage::Response { ok: true, .. }) {
        return Err(HostError::new(
            ErrorCode::ServiceUnavailable,
            "Download worker rejected control",
        ));
    }
    // The reader records a confirmed worker effect even if its requesting UI
    // has gone away. Only delivery of this request result remains scoped here.
    {
        let identity=downloads_domain::identity(&engine,&target.id,&Control::from_remote(context))?.ok_or_else(||failure(control::MISSING.into()))?;
        if identity.generation.as_deref() != Some(target.run.as_str())
            || (action == "pause"
                && (identity.run.as_deref() != Some(target.run.as_str())
                    || identity.status != "paused"))
        {
            return Err(failure(control::CHANGED.into()));
        }
    }
    authorized_all(&host.lifecycle, binding, PERMISSIONS, || context.check())?;
    Ok(Value::Null)
}

