//! mono.webserver: listener and registered routes, independent of business methods.
use super::{assembly::State,connection};
use std::{net::{SocketAddr,TcpListener},sync::{Mutex,Weak,atomic::{AtomicBool,Ordering}},time::Duration};
use tauri::Manager;

pub(super) struct Server { shutdown:Mutex<Option<tokio::sync::oneshot::Sender<()>>> }
impl Drop for Server {
    fn drop(&mut self) {if let Ok(sender)=self.shutdown.get_mut(){if let Some(sender)=sender.take(){let _=sender.send(());}}}
}
pub(super) fn bind(address:SocketAddr)->Result<TcpListener,String> {
    if !address.ip().is_loopback(){return Err("Web listener must use loopback".into());}
    let listener=TcpListener::bind(address).map_err(|error|format!("Mono Web listen failed: {error}"))?;
    listener.set_nonblocking(true).map_err(|error|error.to_string())?;
    Ok(listener)
}
pub(super) fn start(app:&tauri::AppHandle,listener:TcpListener,routes:axum::Router,state:State,leases:Vec<Weak<AtomicBool>>)->Result<(),String> {
    // Convert before reporting readiness, so a runtime registration error is propagated.
    let listener={let _guard=tauri::async_runtime::handle().inner().enter();tokio::net::TcpListener::from_std(listener).map_err(|error|error.to_string())?};
    let(tx,rx)=tokio::sync::oneshot::channel();
    if !app.manage(Server{shutdown:Mutex::new(Some(tx))}){return Err("Web listener is already running".into());}
    super::components::listening(app).map_err(|error|error.message)?;
    let listening=super::components::leases_for(app,&["mono.web-startup","mono.webserver"]);
    tauri::async_runtime::spawn(async move {
        let maintenance=state.clone();
        let task=tokio::spawn(async move{loop{tokio::time::sleep(Duration::from_secs(10)).await;connection::expire(&maintenance);}});
        let closing=state.clone();
        let retiring=leases.clone();
        let result=serve(listener,routes,rx,listening,move||connection::close_all(&closing)).await;
        task.abort();connection::close_all(&state);
        super::components::retire(&state.app,&retiring);
        if let Err(error)=result{eprintln!("[mono.webserver] {error}");}
    });
    Ok(())
}

pub(super) async fn serve(listener:tokio::net::TcpListener,routes:axum::Router,rx:tokio::sync::oneshot::Receiver<()>,leases:Vec<Weak<AtomicBool>>,close:impl FnOnce()+Send+'static)->Result<(),std::io::Error> {
    axum::serve(listener,routes).with_graceful_shutdown(async move {
        tokio::select!{_=rx=>{},_=async move{loop{
            if leases.iter().any(|lease|!lease.upgrade().is_some_and(|lease|lease.load(Ordering::Acquire))){break;}
            tokio::time::sleep(Duration::from_millis(100)).await;
        }}=>{}}
        close();
    }).await
}






































