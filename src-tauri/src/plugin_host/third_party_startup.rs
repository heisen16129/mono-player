use super::{commands::HostState, host_js, js_runtime, runtime_entries};
use std::sync::Mutex;
use tauri::{AppHandle, Manager};

#[derive(Default)]
struct Status {
    started: bool,
    running: bool,
    pending: bool,
    closing: bool,
}

impl Status {
    fn request(&mut self, catalog_changed: bool) -> bool {
        if self.closing || (self.started && !catalog_changed) { return false; }
        if self.running {
            self.pending = true;
            return false;
        }
        self.started = true;
        self.running = true;
        true
    }

    fn next_pass(&mut self) -> bool {
        if !self.closing && std::mem::take(&mut self.pending) { return true; }
        self.running = false;
        false
    }
}

#[derive(Default)]
pub(crate) struct Startup(Mutex<Status>);

impl Startup {
    pub(crate) fn is_closing(&self) -> bool {
        self.0.lock().map_or(true, |status| status.closing)
    }
}

pub(crate) fn schedule(app: &AppHandle, catalog_changed: bool) {
    let host = app.state::<HostState>();
    let Ok(mut status) = host.third_party_startup.0.lock() else { return };
    if !status.request(catalog_changed) { return; }
    drop(status);

    let app = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let host = app.state::<HostState>();
        loop {
            if host.third_party_startup.is_closing() { break; }
            prepare_host_js(&app, &host);
            super::sources_remote::notify_availability(&app);
            if !host.third_party_startup.is_closing() {
                runtime_entries::changed(&app);
            }
            let Ok(mut status) = host.third_party_startup.0.lock() else { return };
            if !status.next_pass() { break; }
        }
    });
}

pub(crate) fn prepare_host_js(app: &AppHandle, host: &HostState) {
    let Ok(_package_change)=host.package_changes.lock() else {return};
    let enabled = host.lifecycle.lock().is_ok_and(|life| js_runtime::lifecycle::lease(&life).is_ok());
    if enabled {
        if let Some(db) = &host.domains {
            if let Err(error) = host_js::ensure_registered(app, host, db) {
                eprintln!("[plugin-host] Host JS preparation failed: {:?}: {}", error.code, error.message);
            }
        }
    }
}

pub(crate) fn close(host: &HostState) {
    if let Ok(mut status) = host.third_party_startup.0.lock() {
        status.closing = true;
    }
}
