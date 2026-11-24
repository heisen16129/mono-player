use super::{auth::Sessions,connection,runtime};
use std::{sync::{Arc,Mutex}};

#[derive(Clone)]
pub(super) struct State {
    pub app:tauri::AppHandle,
    pub sessions:Arc<Mutex<Sessions>>,
    pub origins:Vec<String>,
}
pub(crate) fn start(app:&tauri::AppHandle)->Result<(),String> {
    let config=super::startup::provide(app)?;
    if !config.enabled {return Ok(());}
    let address=config.address;
    let listener=super::server::bind(address)?;
    let origin=format!("http://{address}");
    let frontend=config.frontend.clone();
    let leases=super::components::mount(app).map_err(|error|error.message)?;
    let sessions=Sessions::new();let entry=format!("{frontend}/#mono-connect={}",sessions.entry());
    let state=State{app:app.clone(),sessions:Arc::new(Mutex::new(sessions)),origins:vec![origin.clone(),frontend.clone()]};
    let routes=match connection::routes(state.clone()) {
        Ok(routes)=>routes,
        Err(error)=>{super::components::retire(app,&leases);return Err(error.message);},
    };
    let routes=match runtime::routes(&state,routes) {
        Ok(routes)=>routes.with_state(state.clone()),
        Err(error)=>{super::components::retire(app,&leases);return Err(error);},
    };
    if let Err(error)=super::server::start(app,listener,routes,state,leases.clone()) {
        super::components::retire(app,&leases);
        return Err(error);
    }
    runtime::publish(&frontend,&entry,config.open_browser);
    Ok(())
}
