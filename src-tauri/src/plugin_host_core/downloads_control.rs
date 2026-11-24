
use super::downloads::{busy, failure, record_id as parse};
use crate::{
    download_records::control,
    database::downloads_domain,
    models::download_record::DownloadControlAction as Action,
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
const PERMISSIONS: &[&str] = &["downloads.read", "downloads.control"];

pub(super) fn dispatch(app:&tauri::AppHandle,request:&Request,context:&crate::plugin_host::remote::native::CallContext<'_>)->Result<Value>{
    let binding=&context.access.consumer_binding;let deadline=context.deadline;
    let id = parse(&request.params)?;
    let control_action=if request.method=="downloads.resume"{Action::Resume}else{Action::Pause};
    let action=control_action.worker_action();
    let host = app.state::<HostState>();
    authorized_all(&host.lifecycle, binding, PERMISSIONS, || context.check())?;
    let state = app.state::<AppState>();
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
    if crate::workers::download::inactive_control(&response, &target.run) {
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

