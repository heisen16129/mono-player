use crate::plugin_host::downloads_remote::operations::downloads::{busy, record_id};
use crate::{
    plugin_host::downloads_remote::download_records::delete,
    plugin_host::downloads_remote::repository::downloads_domain,
    plugin_host::storage::{domain::{Domains},sqlite::{Control}},
    models::plugin_host::{ErrorCode, HostError, Request, Result},
    plugin_host::{
        commands::HostState,
        requests::authorized_all,
    },
    plugin_host::downloads_remote::state::DownloadState,
};
use serde_json::Value;
use tauri::Manager;
const PERMISSIONS: &[&str] = &[
    "downloads.read",
    "downloads.records.write",
    "downloads.files.delete",
];

pub(crate) fn dispatch(app:&tauri::AppHandle,request:&Request,context:&crate::plugin_host::remote::native::CallContext<'_>)->Result<Value>{
    let binding=&context.access.consumer_binding;
    let id = record_id(&request.params)?;
    let host = app.state::<HostState>();
    authorized_all(&host.lifecycle, binding, PERMISSIONS, || context.check())?;
    let state = app.state::<DownloadState>();
    // Serialize record replacement without keeping the shared database or
    // lifecycle locked during filesystem work. Other writes only try this gate.
    let _mutation = state.download_mutation.try_lock().map_err(|_| busy())?;
    let engine=app.state::<Domains>();
    let target=downloads_domain::prepare_delete(&engine,&id,&Control::from_remote(context))?;
    let paths =
        delete::paths(&target).map_err(|message| HostError::new(ErrorCode::Conflict, message))?;
    let grant = || {
        authorized_all(&host.lifecycle,binding,PERMISSIONS,||context.check())?;
        downloads_domain::check_delete(&engine,&target,&Control::from_remote(context))
    };
    delete::remove_checked(&paths, grant).map_err(|error| match error {
        delete::DeleteFailure::Authorization(error) => error,
        delete::DeleteFailure::Filesystem => HostError::new(
            ErrorCode::ServiceUnavailable,
            "部分下载文件删除失败，记录已保留，请刷新后重试",
        ),
    })?;
    authorized_all(&host.lifecycle,binding,PERMISSIONS,||context.check())?;
    downloads_domain::commit_delete(&engine,&target,&Control::from_remote(context))?;
    let _ = crate::plugin_host::service_events::emit_download(
        app,
        &crate::plugin_host::downloads_remote::downloads::DownloadQueueEvent {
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
