use crate::plugin_host::downloads_remote::operations::downloads::{failure, record_id};
use crate::{
    plugin_host::downloads_remote::repository::downloads_domain,
    plugin_host::downloads_remote::download_records::control,
    plugin_host::downloads_remote::models::download_record::DownloadAdmission,
    plugin_host::storage::{domain::{Domains},sqlite::{Control}},
    models::plugin_host::{Request, Result},
    plugin_host::{
        commands::HostState,
        requests::authorized_all,
    },
};
use serde_json::Value;
use tauri::Manager;
const PERMISSIONS: &[&str] = &["downloads.read", "downloads.control", "downloads.enqueue"];

pub(crate) fn dispatch(app:&tauri::AppHandle,request:&Request,context:&crate::plugin_host::remote::native::CallContext<'_>)->Result<Value>{
    let binding=&context.access.consumer_binding;
    let id = record_id(&request.params)?;
    let host = app.state::<HostState>();
    authorized_all(
        &host.lifecycle,
        binding,
        &["downloads.read", "downloads.control"],
        || context.check(),
    )?;
    if request.method == "downloads.resume" {
        let running=downloads_domain::identity(&app.state::<Domains>(),&id,&Control::from_remote(context))?.ok_or_else(||failure(control::MISSING.into()))?.run.is_some();
        if running {
            return crate::plugin_host::downloads_remote::operations::downloads_control::dispatch(app, request, context);
        }
    }
    authorized_all(&host.lifecycle, binding, PERMISSIONS, || context.check())?;
    let target=downloads_domain::prepare_retry(&app.state::<Domains>(),&id,&Control::from_remote(context))?;
    let run = uuid::Uuid::new_v4().to_string();
    super::downloads_queue::schedule(app, context, PERMISSIONS, DownloadAdmission::Retry { target, run }, |app,context,request| {
        let host=app.state::<HostState>();let binding=&context.access.consumer_binding;
        crate::plugin_host::sources_remote::download::prepare(app,binding,request,context.deadline,context.ticket,&||authorized_all(&host.lifecycle,binding,PERMISSIONS,||context.check()))
    })?;
    authorized_all(&host.lifecycle, binding, PERMISSIONS, || {
        context.check()?;
        Ok(Value::Null)
    })
}
