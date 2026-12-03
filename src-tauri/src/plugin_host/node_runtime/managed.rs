//! Profile owns only the exact Node identities it started, never manual replacements.
use crate::plugin_host::profile::NodeEntry;
use crate::{models::plugin_host::{ErrorCode, HostError, Result, RuntimeState}, plugin_host::{node_runtime::background, commands::HostState, gateway::Binding, node_runtime::assets::Assets, requests::Deadline}};
use std::{collections::BTreeMap, path::Path};

#[derive(Default)]
pub(crate) struct ManagedNodes { owned: BTreeMap<String, Binding> }

impl ManagedNodes {
    pub(crate) fn reconcile(&mut self, state: &HostState, entries: &[NodeEntry], packages: &Path, cache: &Path,
        assets: impl FnOnce() -> Result<Assets>, deadline: Deadline) -> Result<()> {
        let current = || state.lifecycle.lock().map(|life| life.snapshot())
            .map_err(|_| HostError::new(ErrorCode::ServiceUnavailable, "Host lifecycle is unavailable"));
        for id in self.owned.keys().cloned().collect::<Vec<_>>() {
            let binding = &self.owned[&id];
            let instance = current()?.into_iter().find(|instance| instance.plugin_id == id && instance.instance_id == binding.instance_id && instance.revision == binding.revision);
            let wanted = entries.iter().any(|entry| entry.id == id && !entry.disabled && entry.revision == binding.revision);
            let authorized = if wanted {
                background::node_authorized_domain(state,&id,&binding.revision,deadline)?
            } else { false };
            if authorized && instance.as_ref().is_some_and(|instance| matches!(instance.state, RuntimeState::Starting | RuntimeState::Waiting | RuntimeState::Running)) { continue; }
            if instance.is_some() {
                match background::stop(state, &id, &binding.instance_id, &binding.revision) {
                    Ok(true) => {},
                    Ok(false) => continue, // Keep ownership until deferred cleanup completes.
                    Err(error) if error.code == ErrorCode::PluginDisabled => {},
                    Err(error) => return Err(error),
                }
            }
            self.owned.remove(&id);
        }
        let mut runtime = None;
        let mut assets = Some(assets);
        for entry in entries.iter().filter(|entry| !entry.disabled) {
            if self.owned.contains_key(&entry.id) { continue; }
            let result = (|| {
                deadline.check()?;
                // Admission is rechecked even when a manually started instance is already present.
                background::validate_node_domain(state,&entry.id,&entry.revision,deadline)?;
                if let Some(instance) = current()?.into_iter().find(|instance| instance.plugin_id == entry.id) {
                    if instance.host_owned && instance.revision == entry.revision && matches!(instance.state, RuntimeState::Starting | RuntimeState::Waiting | RuntimeState::Running) {
                        return Ok(None); // Reuse visibility, but do not acquire ownership.
                    }
                    return Err(HostError::new(ErrorCode::Conflict, "Another plugin identity is still present"));
                }
                if runtime.is_none() { runtime = Some(assets.take().expect("single runtime initialization")()); }
                let assets = runtime.as_ref().unwrap().as_ref().map_err(|error| HostError::new(error.code.clone(), "Pinned Node runtime is unavailable"))?;
                background::start_node(state, packages, cache, assets, &entry.id, &entry.revision, deadline).map(Some)
            })();
            match result {
                Ok(Some(binding)) => { self.owned.insert(entry.id.clone(), binding); },
                Ok(None) => {},
                Err(error) => eprintln!("[plugin-runtime] {}: {:?}: {}", entry.id, error.code, error.message),
            }
        }
        Ok(())
    }
}
