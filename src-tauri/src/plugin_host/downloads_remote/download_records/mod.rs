
pub(crate) mod control;
pub(crate) mod records;
pub(crate) mod reveal;
pub(crate) mod retry;
pub(crate) mod delete;
use crate::{plugin_host::downloads_remote::repository::downloads_domain, plugin_host::{storage::{domain::{Domains},sqlite::{Control}},requests::Deadline}, plugin_host::downloads_remote::downloads::DownloadQueueEvent};
use tauri::{AppHandle, Manager};



pub(crate) fn handle_event(app: &AppHandle, mut event: DownloadQueueEvent) {
    let result=downloads_domain::apply_event(&app.state::<Domains>(),event.clone(),&Control::new(Deadline::after(std::time::Duration::from_secs(5))));
    match result {
        Ok(Some(item)) => {
            event.task_id = item.id;
            if let Ok(mut payload) = serde_json::to_value(&event) {
                if matches!(event.status.as_str(), "downloaded" | "failed") {
                    payload["title"] = serde_json::json!(item.title);
                }
                crate::plugin_host::downloads_remote::emit(app, &payload);
            }
        }
        Ok(None) => (),
        Err(error) => eprintln!("[downloads] {error}"),
    }
}



pub(crate) fn worker_stopped(app: &AppHandle) {
    let result=downloads_domain::worker_stopped(&app.state::<Domains>(),&Control::new(Deadline::after(std::time::Duration::from_secs(5))));
    match result {
        Ok(events) => for event in events { let _ = crate::plugin_host::service_events::emit_download(app,&event); },
        Err(error) => eprintln!("[downloads] {error}"),
    }
}




