
use crate::{
    models::plugin_host::{ErrorCode, HostError, Request, Result},
    plugin_host::{
        commands::HostState,

        requests::{authorized_all},
    },
    scanner::batch::ScanBatchState,
};
use serde_json::Value;
use tauri::Manager;
#[derive(serde::Deserialize)]
#[serde(deny_unknown_fields)]
struct StartParams {paths:Vec<String>}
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
pub(super) fn dispatch(app:&tauri::AppHandle,request:&Request,context:&crate::plugin_host::remote::native::CallContext<'_>)->Result<Value>{
    let binding=&context.access.consumer_binding;
    match request.method.as_str() {
        "library.scan.start"=>{
            let input:StartParams=serde_json::from_value(request.params.clone()).map_err(|_|HostError::invalid("Invalid scan start parameters"))?;
            return crate::scanner::jobs::start(app,context,input.paths);
        },
        "library.scan.result"|"library.scan.cancel"=>{
            let input=job_params(&request.params)?;
            return crate::scanner::jobs::outcome(app,context,&input.job_id,request.method=="library.scan.cancel");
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


