use crate::models::plugin_host::{Result, RuntimeState};
use crate::plugin_host::{commands::HostState, runtime_entries};

pub(super) fn read(app: &crate::context::HostContext, state: &HostState, plugin_id: &str) -> Result<bool> {
    let entries = runtime_entries::commands::read(app, state)?;
    Ok(entries.iter().any(|entry| {
        entry.package.manifest.id == plugin_id
            && entry.installed
            && entry.configured_enabled
            && entry.instances.iter().any(|instance| {
                instance.revision == entry.package.revision
                    && instance.state == RuntimeState::Running
            })
    }))
}
