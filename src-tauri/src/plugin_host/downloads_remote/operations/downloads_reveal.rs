
use crate::plugin_host::downloads_remote::operations::downloads::record_id;
use crate::{
    plugin_host::downloads_remote::download_records::reveal,
    models::plugin_host::{ErrorCode, HostError, Request, Result},
    plugin_host::{commands::HostState,  requests::authorized_all},
    plugin_host::downloads_remote::repository::downloads_domain,
    plugin_host::storage::{domain::{Domains},sqlite::{Control}},
};
use serde_json::Value;
use tauri::Manager;
const PERMISSIONS:&[&str]=&["downloads.read","downloads.reveal"];

pub(crate) fn dispatch(app:&tauri::AppHandle,request:&Request,context:&crate::plugin_host::remote::native::CallContext<'_>)->Result<Value>{
    let binding=&context.access.consumer_binding;
    let id=record_id(&request.params)?;
    let host=app.state::<HostState>();
    authorized_all(&host.lifecycle,binding,PERMISSIONS,||context.check())?;
    let engine=app.state::<Domains>();
    let mut target=downloads_domain::prepare_reveal(&engine,&id,&Control::from_remote(context))?;
    reveal::resolve(&mut target).map_err(|_|HostError::new(ErrorCode::NotFound,"下载文件不存在"))?;
    downloads_domain::check_reveal(&engine,&target,&Control::from_remote(context))?;
    authorized_all(&host.lifecycle,binding,PERMISSIONS,||{
        context.check()?;
        crate::plugin_host::storage_files::local::reveal_file(&target.path).map_err(|_|HostError::new(ErrorCode::ServiceUnavailable,"无法打开下载文件所在目录"))?;
        Ok(Value::Null)
    })
}


