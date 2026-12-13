use super::assembly::State;
use crate::{models::plugin_host::{ErrorCode,HostError,Result},plugin_host::{self as host,commands::HostState,host_operations::Caller}};
use serde_json::{Value,json};
use tauri::Manager;

fn validate_control(operation:&str,params:&Value)->Result<()> {
    let spec:Value=serde_json::from_slice(include_bytes!("../../../../packages/plugin-contracts/src/web-host-operations.json")).expect("compiled Web control contract");
    let fields=spec.get(operation).ok_or_else(||HostError::new(ErrorCode::NotFound,"Unknown host operation"))?;
    let input=params.as_object().ok_or_else(||HostError::invalid("Host control parameters must be an object"))?;
    for key in input.keys(){if fields["required"].get(key).is_none() && fields["optional"].get(key).is_none(){return Err(HostError::invalid("Unexpected host control parameter"));}}
    for group in ["required","optional"] {
        for(key,kind)in fields[group].as_object().into_iter().flatten(){
            let Some(value)=input.get(key) else {if group=="required"{return Err(HostError::invalid(format!("Missing {key}")));}continue;};
            let valid=match kind.as_str(){Some("string")=>value.as_str().is_some_and(|value|!value.trim().is_empty()),Some("object")=>value.is_object(),Some("array")=>value.is_array(),Some("number")=>value.as_f64().is_some_and(|value|value.is_finite() && value>=0.0),_=>false};
            if !valid{return Err(HostError::invalid(format!("Invalid {key}")));}
        }
    }
    if operation=="reload/begin" {
        for entry in input["instances"].as_array().unwrap() {
            let object=entry.as_object().ok_or_else(||HostError::invalid("Invalid reload instance"))?;
            if object.len()!=3 || !["pluginId","instanceId","revision"].iter().all(|key|object.get(*key).and_then(Value::as_str).is_some_and(|value|!value.trim().is_empty())) {return Err(HostError::invalid("Reload instance requires pluginId, instanceId and revision"));}
            let revision=object["revision"].as_str().unwrap();
            if revision.len()!=64 || !revision.bytes().all(|byte|byte.is_ascii_hexdigit()){return Err(HostError::invalid("Invalid reload revision"));}
        }
    }
    Ok(())
}
fn check_reload_revision(life:&host::lifecycle::Lifecycle,entry:&Value)->Result<()> {
    let instance=life.authorize(text(entry,"pluginId")?,text(entry,"instanceId")?,None)?;
    if instance.revision!=text(entry,"revision")?{return Err(HostError::new(ErrorCode::Conflict,"Reload instance revision changed"));}
    Ok(())
}
fn text<'a>(params:&'a Value,key:&str)->Result<&'a str>{params[key].as_str().ok_or_else(||HostError::invalid(format!("Missing {key}")))}
pub(super) async fn execute(state:&State,caller:Caller,operation:String,params:Value)->Result<Value> {
    validate_control(&operation,&params)?;
    if operation=="request" {
        return host::requests::dispatch(caller,&state.app.state::<HostState>(),text(&params,"pluginId")?.into(),text(&params,"instanceId")?.into(),params["request"].clone()).await;
    }
    let app=state.app.clone();
    tauri::async_runtime::spawn_blocking(move||{
        let Caller::Browser{alive,mutation,..}=&caller else{return Err(HostError::invalid("Browser caller required"));};
        let _guard=mutation.lock().map_err(|_|HostError::new(ErrorCode::Internal,"Page mutation unavailable"))?;
        if !alive.load(std::sync::atomic::Ordering::Acquire){return Err(HostError::new(ErrorCode::PluginDisabled,"Browser page disconnected"));}
        run(&app,&caller,&operation,&params)
    }).await
        .map_err(|_|HostError::new(ErrorCode::Internal,"Host operation failed"))?
}
fn run(app:&tauri::AppHandle,caller:&Caller,operation:&str,params:&Value)->Result<Value> {
    let state=app.state::<HostState>();
    let Caller::Browser{owner,..}=caller else{return Err(HostError::invalid("Browser caller required"));};
    match operation {
        "bootstrap"=>{
            let scope=match text(params,"scope")? {"startup"=>host::builtins::BuiltinScope::Startup,"application"=>host::builtins::BuiltinScope::Application,_=>return Err(HostError::new(ErrorCode::Unsupported,"Browser cannot start native windows"))};
            let(activations,profile)=host::commands::bootstrap_entries(app,&state,scope,Some(owner),params["profile"].as_str())?;
            if profile.is_some() {
                host::third_party_startup::schedule(app, false);
            }
            Ok(json!(activations))
        },
        "page/start"|"page/startup"=>{
            let mode=params["mode"].as_str().unwrap_or("page");
            if !matches!(mode,"page"|"preview"|"settings"){return Err(HostError::invalid("Invalid page mode"));}
            let root=state.packages_root.as_ref().ok_or_else(||HostError::new(ErrorCode::ServiceUnavailable,"Plugin storage unavailable"))?;
            let catalog=state.catalog.lock().map_err(|_|HostError::new(ErrorCode::Internal,"Catalog unavailable"))?;
            let db=catalog.as_ref().ok_or_else(||HostError::new(ErrorCode::ServiceUnavailable,"Catalog unavailable"))?;
            let services={let life=state.lifecycle.lock().map_err(|_|HostError::new(ErrorCode::Internal,"Lifecycle unavailable"))?;state.remote_services.lock().map_err(|_|HostError::new(ErrorCode::Internal,"Registry unavailable"))?.available(db,&life)?};
            let prepared=if operation=="page/startup" {
                host::pages::prepare_startup(db,root,&services,host::startup_styles::selected(app).as_deref())?
            } else {
                host::pages::prepare_with_services(db,root,text(params,"pluginId")?,&services)?
            };
            let mut life=state.lifecycle.lock().map_err(|_|HostError::new(ErrorCode::Internal,"Lifecycle unavailable"))?;
            let result=state.pages.lock().map_err(|_|HostError::new(ErrorCode::Internal,"Pages unavailable"))?.start_page(&mut life,prepared,&format!("web:{owner}"),mode=="preview",mode=="settings")?;
            Ok(json!(result))
        },
        "ready"|"waiting"|"stop"|"stopped"|"cancel"=>{
            let plugin=text(params,"pluginId")?;let instance=text(params,"instanceId")?;
            caller.authorize(&state,plugin,instance)?;
            if operation=="cancel" {
                return host::host_operations::cancel(&state,plugin,instance,text(params,"requestId")?).map(|_|Value::Null);
            }
            use host::host_operations::Transition;
            let transition=match operation {"ready"=>Transition::Ready,"waiting"=>Transition::Waiting,"stop"=>Transition::Stop,_=>Transition::Stopped};
            host::host_operations::transition(caller,&state,plugin,instance,transition)?;
            Ok(Value::Null)
        },
        "profile/list"=>Ok(json!(host::profile::web_names())),
        "profile/read"=>{
            let root=crate::paths::data(app.path()).map_err(|_|HostError::invalid("Profile storage unavailable"))?;
            let catalog=host::profile::ProfileCatalog::new(root);
            let files=catalog.web_files(params["name"].as_str().unwrap_or("all"))?;
            let db=state.domains.as_ref().ok_or_else(||HostError::invalid("Profile storage unavailable"))?;
            Ok(json!(host::profile::resolve(&files,db,state.packages_root.as_deref(),files.read_document()?)?))
        },
        "reload/begin"=>{
            let entries=params["instances"].as_array().ok_or_else(||HostError::invalid("Missing instances"))?;
            for entry in entries {
                caller.authorize(&state,text(entry,"pluginId")?,text(entry,"instanceId")?)?;
                let life=state.lifecycle.lock().map_err(|_|HostError::new(ErrorCode::Internal,"Lifecycle unavailable"))?;
                check_reload_revision(&life,entry)?;
            }
            // This carrier rebuilds its own tree rather than using the desktop's shared reload transaction.
            Ok(json!({"fullReload":true,"stop":[]}))
        },
        "reload/commit"|"reload/cancel"=>Err(HostError::new(ErrorCode::Conflict,"Browser has no pending subtree reload transaction")),
        _=>Err(HostError::new(ErrorCode::NotFound,"Unknown host operation")),
    }
}

pub(super) fn retire(app:&tauri::AppHandle,owner:&str) {
    if let Err(error)=retire_host(&app.state::<HostState>(),owner){eprintln!("[mono.web-connection] page cleanup failed: {}",error.message);}
}
fn retire_host(state:&HostState,owner:&str)->Result<()> {
    let mut life=state.lifecycle.lock().map_err(|_|HostError::new(ErrorCode::Internal,"Lifecycle unavailable"))?;
    state.pages.lock().map_err(|_|HostError::new(ErrorCode::Internal,"Page registry unavailable"))?.reset_window(&mut life,&format!("web:{owner}"))?;
    for instance in life.snapshot().into_iter().filter(|item|item.owner.as_deref()==Some(owner)){
        life.request_stop(&instance.plugin_id,&instance.instance_id)?;
        life.window_stopped(&instance.plugin_id,&instance.instance_id)?;
        state.trusted_ui.lock().map_err(|_|HostError::new(ErrorCode::Internal,"UI registry unavailable"))?.release(&instance.instance_id);
    }
    Ok(())
}







































