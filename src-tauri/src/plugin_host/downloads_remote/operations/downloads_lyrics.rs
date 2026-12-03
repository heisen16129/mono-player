use crate::{
    plugin_host::downloads_remote::downloads::lyrics,
    models::plugin_host::{ErrorCode, HostError, Request, Result},
    plugin_host::{
        commands::HostState,
        requests::authorized_all,
    },
};
use serde_json::Value;
use tauri::Manager;
const PERMISSIONS: &[&str] = &["downloads.lyrics.write"];
pub(crate) fn dispatch(app:&tauri::AppHandle,request:&Request,context:&crate::plugin_host::remote::native::CallContext<'_>)->Result<Value>{
    let binding=&context.access.consumer_binding;
    let request = serde_json::from_value(request.params.clone())
        .map_err(|_| HostError::invalid("Invalid lyrics download request"))?;
    let prepared = lyrics::prepare(request).map_err(HostError::invalid)?;
    let host = app.state::<HostState>();
    let files={
        let life=host.lifecycle.lock().map_err(|_|HostError::new(ErrorCode::Internal,"File lifecycle unavailable"))?;
        let registry=host.remote_services.lock().map_err(|_|HostError::new(ErrorCode::Internal,"File registry unavailable"))?;
        crate::plugin_host::storage_files::managed_scope(prepared.directory.clone(),&life,&registry)?
    };
    let grant = || authorized_all(&host.lifecycle, binding, PERMISSIONS, || context.check());
    let path = lyrics::save(&prepared, &files, grant).map_err(|error| match error {
        lyrics::SaveFailure::Authorization(error) => error,
        lyrics::SaveFailure::Filesystem => {
            HostError::new(ErrorCode::ServiceUnavailable, "歌词保存失败")
        }
    })?;
    authorized_all(&host.lifecycle, binding, PERMISSIONS, || {
        context.check()?;
        Ok(serde_json::json!({"path":path}))
    })
}
