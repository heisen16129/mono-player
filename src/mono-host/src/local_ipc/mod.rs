//! Authenticated local IPC for native Remote clients and Desktop.
mod control;
mod remote;
mod desktop_session;
use mono_ipc_protocol::{pipe,Response};
use crate::models::plugin_host::{ErrorCode,HostError,Request,API_VERSION};
use crate::plugin_host::{commands::HostState,manifest::{self,Trust},repository};
use sha2::{Digest,Sha256};
use std::{io,time::Duration};
use tokio::io::AsyncReadExt;
type Result<T>=std::result::Result<T,Box<dyn std::error::Error>>;
pub fn start(app:crate::context::HostContext,profile:String)->Result<()> {
    let sid=pipe::user_sid()?;
    let address=pipe::address(&sid,crate::paths::portable());
    let state=app.state::<HostState>();
    let runtime=tokio::runtime::Builder::new_current_thread().enable_all().build()?;
    let listener = { let _guard = runtime.enter(); pipe::server::listen(&address, &sid, true)? };
    let bytes = include_bytes!("package.json");
    let manifest = manifest::parse(bytes, Trust::Builtin, env!("CARGO_PKG_VERSION")).map_err(|error| error.message)?;
    let revision = format!("{:x}", Sha256::digest(bytes));
    let storage = state.domains.as_ref().ok_or("Plugin catalog could not be opened")?;
    let lease = {
        let mut life = state.lifecycle.lock().map_err(|_| "Plugin lifecycle is unavailable")?;
        repository::install(storage, &manifest, &revision, Trust::Builtin).map_err(|error| error.message)?;
        repository::authorize(storage, &manifest.id, &revision, &[]).map_err(|error| error.message)?;
        let instance = life.start_background(&manifest.id, &revision, Default::default()).map_err(|error| error.message)?;
        life.ready(&manifest.id, &instance.instance_id).map_err(|error| error.message)?;
        instance.lease()
    };
    drop(state);
    std::thread::Builder::new().name("mono-local-ipc".into()).spawn(move || {
        let exit=app.clone();
        if let Err(error) = runtime.block_on(serve(app,listener,&profile,&address,&sid,lease)) {
            eprintln!("Local IPC listener failed: {error}");
            exit.exit(1);
        }
    })?;
    Ok(())
}

async fn serve(app:crate::context::HostContext,mut listener: tokio::net::windows::named_pipe::NamedPipeServer, profile: &str, address: &str, sid: &str, lease: std::sync::Weak<std::sync::atomic::AtomicBool>) -> io::Result<()> {
    loop {
        if !lease.upgrade().is_some_and(|lease| lease.load(std::sync::atomic::Ordering::Acquire)) {
            return Ok(());
        }
        let connected = tokio::time::timeout(Duration::from_millis(250), listener.connect()).await;
        let Ok(connected) = connected else { continue; };
        if let Err(error) = connected {
            if !pipe::disconnected(&error) { return Err(error); }
            // A client can leave after opening the pipe but before the server accepts it.
            listener = pipe::server::listen(address, sid, false)?;
            continue;
        }
        // Keep a listening instance available while this client is being served.
        let mut client = std::mem::replace(&mut listener, pipe::server::listen(address, sid, false)?);
        let request = tokio::time::timeout(Duration::from_secs(2), pipe::read::<serde_json::Value>(&mut client)).await;
        if let Ok(Ok(value)) = request {
            if value["kind"]=="connect" {
                if let Ok(mono_ipc_protocol::desktop::Client::Connect{version,providers})=serde_json::from_value(value){let app=app.clone();crate::runtime::spawn(async move{if let Err(error)=desktop_session::serve(app,client,version,providers).await{eprintln!("[desktop-ipc] connection ended: {error}");}});}
                continue;
            }
            let Ok(request)=serde_json::from_value::<Request>(value) else{continue;};
            // A request carries no plugin identity. The pipe authenticates the local
            // account, and the native Remote adapter supplies the fixed binding.
            let app=app.clone();
            let profile=profile.to_owned();
            crate::runtime::spawn(async move {
                let request_id=request.request_id.clone();
                let exit=app.clone();
                let stop=request.api_version==API_VERSION && request.method=="host.stop";
                let result=crate::runtime::spawn_blocking(move || {
                    if request.api_version!=API_VERSION {
                        return Err(HostError::invalid("Unsupported local Remote protocol version"));
                    }
                    if request.method=="services.call" {
                        if app.is_exiting() { return Err(control::shutting_down()); }
                        remote::dispatch(&app,&request)
                    } else {
                        control::dispatch(&app,&profile,&request)
                    }
                }).await.unwrap_or_else(|_| Err(HostError::new(ErrorCode::Internal,"Local request failed")));
                let should_stop=stop && result.is_ok();
                if tokio::time::timeout(Duration::from_secs(5), pipe::write(&mut client, &Response { request_id, result })).await.is_ok_and(|result| result.is_ok()) {
                    let _ = tokio::time::timeout(Duration::from_secs(2), client.read_u8()).await;
                }
                if should_stop { exit.exit(0); }
            });
        }
    }
}
