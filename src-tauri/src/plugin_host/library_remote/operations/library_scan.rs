
use crate::{
    models::plugin_host::{ErrorCode, HostError, Request, Result},
    plugin_host::{
        commands::HostState,

        requests::{authorized_all},
    },
    plugin_host::library_remote::scanner::batch::ScanBatchState,
};
use serde_json::Value;
use tauri::Manager;
#[derive(serde::Deserialize)]
#[serde(rename_all="camelCase",deny_unknown_fields)]
struct StartParams {paths:Option<Vec<String>>, directory_id:Option<String>}
#[derive(serde::Deserialize)]
#[serde(rename_all="camelCase",deny_unknown_fields)]
struct JobParams {job_id:String}
fn job_params(params:&Value)->Result<JobParams>{
    let input:JobParams=serde_json::from_value(params.clone()).map_err(|_|HostError::invalid("Invalid scan task parameters"))?;
    if uuid::Uuid::parse_str(&input.job_id).is_err(){return Err(HostError::invalid("Invalid scan task ID"));}Ok(input)
}
fn validate(params: &Value) -> Result<()> {
    if params.as_object().map(|params| params.len()) != Some(0) {
        return Err(HostError::invalid("Scan state accepts an empty object"));
    }
    Ok(())
}
pub(crate) fn dispatch(app:&tauri::AppHandle,request:&Request,context:&crate::plugin_host::remote::native::CallContext<'_>)->Result<Value>{
    let binding=&context.access.consumer_binding;
    if request.method=="library.scan.watch" {
        #[derive(serde::Deserialize)] #[serde(deny_unknown_fields)] struct Input {enabled:bool}
        let input:Input=serde_json::from_value(request.params.clone()).map_err(|_|HostError::invalid("Invalid folder watch request"))?;
        let host=app.state::<HostState>();
        authorized_all(&host.lifecycle,binding,&["library.scan.read","library.scan.write"],||context.check())?;
        let paths=crate::plugin_host::library_remote::library_directories::read_paths(app).map_err(|e|HostError::new(ErrorCode::ServiceUnavailable,e))?;
        let (snapshot,start)=app.state::<ScanBatchState>().monitor.lock().map_err(|_|HostError::new(ErrorCode::Internal,"Folder monitor unavailable"))?.configure(paths,input.enabled);
        if start {crate::plugin_host::library_remote::scanner::watch::start_delivery(app.clone());}
        return Ok(snapshot);
    }
    match request.method.as_str() {
        "library.scan.start"=>{
            let input:StartParams=serde_json::from_value(request.params.clone()).map_err(|_|HostError::invalid("Invalid scan start parameters"))?;
            use crate::plugin_host::library_remote::scanner::jobs;
            return match (input.paths, input.directory_id) {
                (Some(paths), None) => jobs::start(app, context, paths),
                (None, Some(id)) if uuid::Uuid::parse_str(&id).is_ok() => jobs::start_selected(app, context, &id),
                _ => Err(HostError::invalid("Provide registered scan paths or one selected directory ID")),
            };
        },
        "library.scan.result"|"library.scan.cancel"=>{
            let input=job_params(&request.params)?;
            return crate::plugin_host::library_remote::scanner::jobs::outcome(app,context,&input.job_id,request.method=="library.scan.cancel");
        },
        _=>{},
    }
    validate(&request.params)?;
    let host = app.state::<HostState>();
    authorized_all(&host.lifecycle, binding, &["library.scan.read"], || {
        context.check()
    })?;
    let progress = app
        .state::<ScanBatchState>()
        .snapshot()
        .map_err(|_| HostError::new(ErrorCode::ServiceUnavailable, "扫描状态不可用"))?;
    authorized_all(&host.lifecycle, binding, &["library.scan.read"], || {
        context.check()?;
        serde_json::to_value(progress)
            .map_err(|_| HostError::new(ErrorCode::Internal, "Cannot encode scan state"))
    })
}


