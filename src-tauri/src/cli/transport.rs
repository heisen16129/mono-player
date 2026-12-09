use super::{commands, pipe, runtime, Command, Request, Response, Result};
use crate::plugin_host::{commands::HostState, manifest::{self, Trust}, repository};
use sha2::{Digest, Sha256};
use std::{io, time::Duration};
use tauri::Manager;
use tokio::io::AsyncReadExt;

pub(crate) fn attach(app: &tauri::AppHandle, carrier: &'static str) -> Result<()> {
    let state = app.state::<HostState>();
    let storage = state.domains.as_ref().ok_or("Plugin catalog could not be opened")?;
    {
        let mut life = state.lifecycle.lock().map_err(|_| "Plugin lifecycle is unavailable")?;
        let mut registry = state.remote_services.lock().map_err(|_| "Service registry is unavailable")?;
        crate::plugin_host::gateway_runtime::ensure(storage, &mut life).map_err(|error| error.message)?;
        use crate::plugin_host::playback_remote as playback;
        playback::mount(app, storage, &mut life, &mut registry,
            playback::implementations(app, playback::operations::dispatch)).map_err(|error| error.message)?;
        let bytes = include_bytes!("manifest.json");
        let manifest = manifest::parse(bytes, Trust::Builtin, env!("CARGO_PKG_VERSION")).map_err(|error| error.message)?;
        let revision = format!("{:x}", Sha256::digest(bytes));
        repository::install(storage, &manifest, &revision, Trust::Builtin).map_err(|error| error.message)?;
        repository::authorize(storage, &manifest.id, &revision, &manifest.permissions).map_err(|error| error.message)?;
        let instance = life.start_background(&manifest.id, &revision, manifest.permissions.into_iter().collect()).map_err(|error| error.message)?;
        life.ready(&manifest.id, &instance.instance_id).map_err(|error| error.message)?;
    }
    let sid = pipe::user_sid()?;
    start(app, pipe::address(&sid), sid, String::new(), carrier)
}

pub(super) fn start(app: &tauri::AppHandle, address: String, sid: String, profile: String, carrier: &'static str) -> Result<()> {
    let runtime = runtime()?;
    let listener = { let _guard = runtime.enter(); pipe::server(&address, &sid, true)? };
    let bytes = include_bytes!("transport.manifest.json");
    let manifest = manifest::parse(bytes, Trust::Builtin, env!("CARGO_PKG_VERSION")).map_err(|error| error.message)?;
    let revision = format!("{:x}", Sha256::digest(bytes));
    let state = app.state::<HostState>();
    let storage = state.domains.as_ref().ok_or("Plugin catalog could not be opened")?;
    let lease = {
        let mut life = state.lifecycle.lock().map_err(|_| "Plugin lifecycle is unavailable")?;
        repository::install(storage, &manifest, &revision, Trust::Builtin).map_err(|error| error.message)?;
        repository::authorize(storage, &manifest.id, &revision, &[]).map_err(|error| error.message)?;
        let instance = life.start_background(&manifest.id, &revision, Default::default()).map_err(|error| error.message)?;
        life.ready(&manifest.id, &instance.instance_id).map_err(|error| error.message)?;
        instance.lease()
    };
    let handle = app.clone();
    std::thread::Builder::new().name("mono-cli-pipe".into()).spawn(move || {
        if let Err(error) = runtime.block_on(serve(&handle, listener, &profile, &address, &sid, lease, carrier)) {
            eprintln!("CLI pipe failed: {error}");
            handle.exit(1);
        }
    })?;
    Ok(())
}

async fn serve(app: &tauri::AppHandle, mut listener: tokio::net::windows::named_pipe::NamedPipeServer, profile: &str, address: &str, sid: &str, lease: std::sync::Weak<std::sync::atomic::AtomicBool>, carrier: &str) -> io::Result<()> {
    loop {
        if !lease.upgrade().is_some_and(|lease| lease.load(std::sync::atomic::Ordering::Acquire)) {
            return Ok(());
        }
        let connected = tokio::time::timeout(Duration::from_millis(250), listener.connect()).await;
        let Ok(connected) = connected else { continue; };
        if let Err(error) = connected {
            if !pipe::disconnected(&error) { return Err(error); }
            // A client can leave after opening the pipe but before the server accepts it.
            listener = pipe::server(address, sid, false)?;
            continue;
        }
        // Keep a listening instance available while this client is being served.
        let mut client = std::mem::replace(&mut listener, pipe::server(address, sid, false)?);
        let request = tokio::time::timeout(Duration::from_secs(2), pipe::read::<Request>(&mut client)).await;
        if let Ok(Ok(request)) = request {
            let stop = request.version == 1 && carrier == "cli" && matches!(&request.command, Command::Stop);
            let result = if request.version == 1 {
                let allowed = carrier == "cli" || matches!(&request.command,
                    Command::Status | Command::Now | Command::Pause | Command::Resume | Command::Next
                    | Command::Previous | Command::Queue | Command::Seek { .. } | Command::PlaybackStop
                    | Command::PlaySong { .. } | Command::Volume { .. } | Command::Downloads
                    | Command::Songs { .. } | Command::Song { .. } | Command::Albums
                    | Command::Playlists | Command::Playlist { .. } | Command::PlayPlaylist { .. }
                    | Command::Favorites | Command::LibraryFolders | Command::LibraryHistory { .. }
                );
                if allowed {
                    commands::dispatch(app, request.command, profile).map(|mut value| {
                        if value.get("running").is_some() {
                            value["host"] = serde_json::json!(carrier);
                            if carrier != "cli" { value["profile"] = serde_json::Value::Null; }
                        }
                        value
                    })
                } else { Err(format!("Command unavailable on the {carrier} host")) }
            } else {
                Err("Unsupported CLI protocol version".into())
            };
            if tokio::time::timeout(Duration::from_secs(5), pipe::write(&mut client, &Response { id: request.id, result })).await.is_ok_and(|result| result.is_ok()) {
                let _ = tokio::time::timeout(Duration::from_secs(2), client.read_u8()).await;
            }
            if stop {
                app.exit(0);
                // Leave the pipe reserved until the process finishes shutting down.
                std::future::pending::<()>().await;
            }
        }
    }
}
