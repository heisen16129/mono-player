use super::downloads::{failure, record_id};
use crate::{
    database::downloads_domain,
    download_records::control,
    models::download_record::DownloadAdmission,
    plugin_host::storage::{domain::{Domains},sqlite::{Control}},
    models::plugin_host::{HostError, Request, Result},
    plugin_host::{
        commands::HostState,
        requests::authorized_all,
    },
};
use serde_json::Value;
use tauri::Manager;
const PERMISSIONS: &[&str] = &["downloads.read", "downloads.control", "downloads.enqueue"];

pub(super) fn dispatch(app:&tauri::AppHandle,request:&Request,context:&crate::plugin_host::remote::native::CallContext<'_>)->Result<Value>{
    let binding=&context.access.consumer_binding;let deadline=context.deadline;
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
            return super::downloads_control::dispatch(app, request, context);
        }
    }
    authorized_all(&host.lifecycle, binding, PERMISSIONS, || context.check())?;
    let mut target=downloads_domain::prepare_retry(&app.state::<Domains>(),&id,&Control::from_remote(context))?;
    // Resolving a source is preparatory; no record or download is created yet.
    let mut download_request = target
        .item
        .download_request
        .clone()
        .ok_or_else(|| HostError::invalid("Missing download request"))?;
    let (resolved,media) = crate::plugin_host::sources_remote::download::prepare(app,binding,&mut download_request,deadline,context.ticket,&||authorized_all(&host.lifecycle,binding,PERMISSIONS,||context.check()))?;
    target.item.download_request=Some(download_request);
    target.item.title=resolved.title.clone();target.item.artist=resolved.artist.clone();target.item.album=resolved.album.clone();target.item.duration=resolved.duration;target.item.artwork=resolved.artwork.clone();
    let run = uuid::Uuid::new_v4().to_string();
    super::downloads_enqueue::send(
        app,
        context,
        PERMISSIONS,
        DownloadAdmission::Retry{target,run},
        resolved,
        media,
    )?;
    authorized_all(&host.lifecycle, binding, PERMISSIONS, || {
        context.check()?;
        Ok(Value::Null)
    })
}
