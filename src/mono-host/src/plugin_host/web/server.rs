//! Web-specific route registration on the common mono.http-server lifecycle.
use axum::Router;
use std::sync::atomic::{AtomicBool,Ordering};
use crate::plugin_host::http_server::{self,transport::Scope};
pub(super) const OWNER:&str="mono.web-runtime";

// Carrier assembly for the native optional HTTP listener.
use super::{assembly::State,connection,startup};
use crate::plugin_host::commands::HostState;

use std::{sync::Weak,time::Duration};
use crate::context::HostContext as AppHandle;
pub(super) fn start_browser(
    app: &AppHandle, routes: Router, state: State, leases: Vec<Weak<AtomicBool>>,
) -> Result<(), String> {
    let host = app.state::<HostState>();
    let port=app.try_state::<startup::Config>().map(|config|Ok(config.address.port())).unwrap_or_else(||startup::Config::read().map(|c|c.address.port()))?;
    let listening = super::components::leases_for(app, &["mono.web-startup", http_server::SERVICE]);
    if listening.len()!=2 {return Err("HTTP server or Web startup is unavailable".into());}
    let mut owner_leases=leases.clone();owner_leases.extend(listening.clone());
    let (_, browser)=host.http.start_native(OWNER,owner_leases,Scope::Loopback,port)?;
    let mut current = browser.lock().map_err(|_| "Web route state is unavailable")?;
    if current.is_some() {
        return Err("Web routes are already running".into());
    }
    *current = Some(routes);
    drop(current);
    crate::runtime::spawn(async move {
        let mut next_expiry = std::time::Instant::now() + Duration::from_secs(10);
        while listening.iter().all(|lease| lease.upgrade().is_some_and(|lease| lease.load(Ordering::Acquire))) {
            tokio::time::sleep(Duration::from_millis(100)).await;
            if std::time::Instant::now() >= next_expiry {
                connection::expire(&state);
                next_expiry = std::time::Instant::now() + Duration::from_secs(10);
            }
        }
        if let Ok(mut current) = browser.lock() {
            current.take();
        }
        connection::close_all(&state);
        state.app.state::<HostState>().http.retire_native(OWNER,&browser);
        super::components::retire(&state.app, &leases);
    });
    Ok(())
}
