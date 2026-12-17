//! The picker never accepts a caller-supplied path or returns the native choice.
use crate::{models::plugin_host::{ErrorCode, HostError, Request, Result},
    plugin_host::{commands::HostState, gateway::library_permissions, requests::authorized_all,
        remote::native::CallContext, library_remote::scanner::{batch::ScanBatchState, jobs}}};
use serde_json::Value;
use std::sync::{Arc, atomic::{AtomicBool, Ordering}};
use tauri::{Emitter, Manager};
use tauri_plugin_dialog::DialogExt;

struct Picker(Arc<AtomicBool>);
impl Drop for Picker {
    fn drop(&mut self) { self.0.store(false, Ordering::Release); }
}

pub(super) fn dispatch(app: &tauri::AppHandle, request: &Request, context: &CallContext<'_>) -> Result<Value> {
    if request.params.as_object().map(|params| params.len()) != Some(0) {
        return Err(HostError::invalid("Folder picker takes no arguments"));
    }
    let host = app.state::<HostState>();
    let binding = &context.access.consumer_binding;
    let permissions = library_permissions(&request.method).ok_or_else(|| HostError::invalid("Invalid folder picker method"))?;
    authorized_all(&host.lifecycle, binding, permissions, || context.check())?;
    if !host.pages.lock().map_err(|_| HostError::new(ErrorCode::ServiceUnavailable, "Page registry unavailable"))?
        .owns_window("main", &binding.plugin_id, &binding.instance_id) {
        return Err(HostError::new(ErrorCode::Unsupported, "Folder selection requires the local Mono window"));
    }
    let window = app.get_webview_window("main").ok_or_else(|| HostError::new(ErrorCode::NotFound,"Mono main window unavailable"))?;
    let batches = app.state::<ScanBatchState>();
    // One native picker at a time, and don't open it while scanning.
    {
        let _idle = batches.idle().map_err(|err| HostError::new(ErrorCode::Conflict,err))?;
        batches.picker_open.compare_exchange(false, true, Ordering::AcqRel, Ordering::Acquire)
            .map_err(|_| HostError::new(ErrorCode::Conflict, "A library folder picker is already open"))?;
    }
    let picker = Picker(batches.picker_open.clone());
    let access = context.access.clone();
    let app = app.clone();
    let builder = app.dialog().file().set_title("选择要扫描到音乐库的文件夹");
    #[cfg(any(target_os = "windows", target_os = "macos"))]
    let builder = builder.set_parent(&window);
    #[cfg(not(any(target_os = "windows", target_os = "macos")))]
    let _ = window;
    builder.pick_folder(move |choice| {
        // The picker can outlive the short RPC; authorization cannot outlive its page.
        tauri::async_runtime::spawn_blocking(move || {
            let _picker = picker;
            let Some(choice) = choice else { return; };
            if access.check().is_err() { return; }
            let result = choice.into_path().map_err(|_| HostError::invalid("Expected a local folder"))
                .and_then(|path| {
                    let path = path.to_str().filter(|value| value.len() <= 32768)
                        .ok_or_else(|| HostError::invalid("Selected folder is unsupported"))?;
                    jobs::start_picked(&app, &access, path.to_owned())
                });
            if let Err(error) = result {
                if access.check().is_ok() {
                    crate::plugin_host::runtime_log::write("warn","library-scan",format_args!("Folder import failed: {:?}",error.code));
                    let _ = app.emit_to("main","mono:library-picker-error",format!("{:?}",error.code));
                }
            }
        });
    });
    Ok(Value::Null)
}
