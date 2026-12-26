use super::{auth::Sessions,connection,runtime};
use std::{sync::{Arc,Mutex}};

#[derive(Clone)]
pub(super) struct State {
    pub app:crate::context::HostContext,
    pub sessions:Arc<Mutex<Sessions>>,
    pub origins:Vec<String>,
}
pub(crate) fn start(app:&crate::context::HostContext)->Result<(),String> {
    app.manage(WebControl::default());
    let config=super::startup::provide(app)?;
    if config.enabled {enable(app,config)?;}
    Ok(())
}
#[derive(Default)]struct WebControl(Mutex<()>);
pub(crate) fn status(app:&crate::context::HostContext)->serde_json::Value{
    let host=app.state::<crate::plugin_host::commands::HostState>();let port=host.http.port(super::server::OWNER);serde_json::json!({"enabled":port.is_some(),"port":port,"origin":port.map(|port|format!("http://127.0.0.1:{port}"))})
}
pub(crate) fn start_explicit(app:&crate::context::HostContext,port:u16,open:bool)->Result<serde_json::Value,String>{
    let config=super::startup::Config::parse(Some("1"),Some(&port.to_string()),Some(if open{"1"}else{"0"}),cfg!(debug_assertions))?;
    enable(app,config)
}
pub(crate) fn stop_explicit(app:&crate::context::HostContext)->Result<serde_json::Value,String>{
    let control=app.state::<WebControl>();let _guard=control.0.lock().map_err(|_|"Web control unavailable")?;
    let host=app.state::<crate::plugin_host::commands::HostState>();let port=host.http.port(super::server::OWNER);
    if let Some(config)=app.try_state::<super::startup::Config>(){let mut config=config.inner().clone();config.enabled=false;app.replace_state(config);}
    let leases=super::components::leases_for(app,&["mono.web-startup","mono.web-connection","mono.web-runtime"]);super::components::retire(app,&leases);
    let deadline=std::time::Instant::now()+std::time::Duration::from_secs(5);
    while host.http.port(super::server::OWNER).is_some()||port.is_some_and(|port|std::net::TcpStream::connect_timeout(&std::net::SocketAddr::from(([127,0,0,1],port)),std::time::Duration::from_millis(50)).is_ok()){
        if std::time::Instant::now()>deadline{return Err("Web listener is still shutting down".into());}std::thread::sleep(std::time::Duration::from_millis(25));
    }
    Ok(status(app))
}
fn enable(app:&crate::context::HostContext,config:super::startup::Config)->Result<serde_json::Value,String>{
    let control=app.state::<WebControl>();let _guard=control.0.lock().map_err(|_|"Web control unavailable")?;
    if app.state::<crate::plugin_host::commands::HostState>().http.port(super::server::OWNER).is_some(){return Ok(status(app));}
    app.replace_state(config.clone());
    let address=config.address;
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
    if let Err(error)=super::server::start_browser(app,routes,state,leases.clone()) {
        super::components::retire(app,&leases);
        return Err(error);
    }
    runtime::publish(&frontend,&entry,config.open_browser);
    Ok(serde_json::json!({"enabled":true,"port":address.port(),"origin":origin,"entry":entry}))
}
