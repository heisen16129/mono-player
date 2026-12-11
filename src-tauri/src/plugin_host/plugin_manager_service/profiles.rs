use crate::{models::plugin_host::{HostError,ErrorCode,Result},plugin_host::{commands::HostState,profile::{self,ProfileCatalog}}};
use serde_json::{Value,json};
use tauri::Manager;

pub(crate) fn call(app:&tauri::AppHandle,method:&str,params:&Value)->Result<Value>{
 let state=app.state::<HostState>();
 let unavailable=||HostError::new(ErrorCode::ServiceUnavailable,"Profile state unavailable");
 if method=="watchProfile"{profile::watch::start(app,&state)?;return Ok(Value::Null);}
 let catalog=ProfileCatalog::new(crate::paths::data(app.path()).map_err(|_|unavailable())?);
 let active=state.active_profile.lock().map_err(|_|unavailable())?;
 let db=state.domains.as_ref().ok_or_else(unavailable)?;
 let name=||params["name"].as_str().map(str::to_owned).ok_or_else(||HostError::invalid("Profile name required"));
 let value=match method{
  "readProfile"=>{
   let name=params["name"].as_str().map(str::to_owned).map(Ok).unwrap_or_else(||active.current(&catalog))?;
   let files=catalog.files(&name)?;
   let document=files.read_document()?;
   json!(profile::resolve(&files,db,state.packages_root.as_deref(),document)?)
  },
  "listProfiles"=>json!(catalog.status(&active)?),
  "selectProfile"=>{catalog.select(&name()?,db,state.packages_root.as_deref())?;json!(catalog.status(&active)?)},
  _=>return Err(HostError::invalid("Unknown profile method")),
 };
 drop(active);
 if method=="selectProfile"{super::emit(app,"profileChanged",Value::Null);}
 Ok(value)
}
