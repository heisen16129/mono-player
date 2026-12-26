use crate::{plugin_host::library_remote::repository::library_domain,models::sqlite_domain::TrackChange,plugin_host::{storage::{domain::{Domains},sqlite::{Control}},requests::Deadline}};
use crate::context::HostContext as AppHandle;

pub fn record(app: &AppHandle, path: &str) -> Result<(), String> {
    let changed = {
        library_domain::change_track(&app.state::<Domains>(),TrackChange::LastPlayed{path:path.into(),timestamp:chrono::Utc::now().timestamp_millis()},
            &Control::new(Deadline::after(std::time::Duration::from_secs(5)))).map_err(|error|error.to_string())?>0
    };
    if changed {
        let _ = crate::plugin_host::service_events::emit_library(app,"recentChanged");
    }
    Ok(())
}
