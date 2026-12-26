//! Process-owned native state. Platform carriers borrow this single instance.
use super::lifecycle::Lifecycle;
use crate::models::plugin_host::Result;
use std::sync::{Arc,Mutex};
pub struct CoreState {
    pub http:super::http_server::Manager,
    pub third_party_startup:super::third_party_startup::Startup,
    pub plugin_actions:super::plugin_actions::ActionRegistry,
    pub audio_stream_plans:Mutex<super::audio_transcode_service::Plans>,
    #[cfg(any(windows,target_os="linux",target_os="macos"))]
    pub subprocess:Arc<super::subprocess::service::Service>,
    pub packages_root: Option<std::path::PathBuf>,
    pub lifecycle: Arc<Mutex<Lifecycle>>,
    pub package_changes:Mutex<()>,
    pub remote_services:Arc<Mutex<super::remote::registry::Registry>>,
    pub remote_calls:Arc<super::remote::calls::Calls>,
    pub resource_references:Mutex<super::remote::resources::Resources>,
    pub file_targets:Mutex<super::file_operations::Targets>,
    pub file_resources:Mutex<Option<super::storage_files::Resources>>,
    pub file_selections:Arc<Mutex<super::file_operations::Selections>>,
    pub media_cache:Arc<super::remote::media_cache::Cache>,
    pub catalog:Arc<Mutex<Option<super::storage::domain::Domains>>>,
    pub domains:Option<super::storage::domain::Domains>,
    pub trusted_ui:Mutex<super::trusted_ui::Registry>,
    pub deferred_pending:super::requests::Pending,
    pub host_js_paused: Mutex<std::collections::BTreeSet<(String,String)>>,
}

impl CoreState {
    pub fn new(packages_root:std::path::PathBuf,domains:super::storage::domain::Domains)->Result<Self>{
        // Remove only the retired compiled runtime's catalog row, never external
        // package metadata, retained data, authorizations, or plugin files.
        let control=super::storage::sqlite::Control::new(super::requests::Deadline::after(std::time::Duration::from_secs(5)));
        super::storage::domain::package_catalog::batch(&domains, |session| {
            session.execute("DELETE FROM plugin_host_packages WHERE id IN ('mono.node-runtime','mono.window-host-service','mono.shortcut-host.service') AND trust='builtin'",[])?;
            Ok(())
        }, &control)?;
        let mut native_lifecycle=Lifecycle::default();
        super::gateway_runtime::ensure(&domains,&mut native_lifecycle)?;
        let lifecycle=Arc::new(Mutex::new(native_lifecycle));
        let catalog=Arc::new(Mutex::new(Some(domains.clone())));
        let remote_services=Arc::new(Mutex::default());
        let remote_calls=Arc::new(super::remote::calls::Calls::persistent(&domains));
        let subprocess=Arc::new(super::subprocess::service::Service::default());
        let media_cache=Arc::new(super::remote::media_cache::Cache::persistent(&domains,packages_root.clone()));
        super::runtime_maintenance::start(&remote_services,&remote_calls,&media_cache);
        #[cfg(any(windows,target_os="linux",target_os="macos"))]
        super::runtime_maintenance::start_subprocess(&subprocess);
        Ok(Self {
            http:Default::default(),audio_stream_plans:Mutex::default(),third_party_startup:Default::default(),plugin_actions:Default::default(),
            #[cfg(any(windows,target_os="linux",target_os="macos"))]
            subprocess, packages_root:Some(packages_root), lifecycle, package_changes:Mutex::default(),
            remote_services,remote_calls,resource_references:Mutex::default(),file_targets:Mutex::default(),
            file_resources:Mutex::default(),file_selections:Arc::default(),media_cache,catalog,domains:Some(domains),
            trusted_ui:Mutex::default(),deferred_pending:Arc::default(),host_js_paused:Mutex::default(),
        })
    }
    pub fn unavailable()->Self{
        let subprocess=Arc::new(super::subprocess::service::Service::default());
        super::runtime_maintenance::start_subprocess(&subprocess);
        Self{http:Default::default(),audio_stream_plans:Mutex::default(),third_party_startup:Default::default(),plugin_actions:Default::default(),subprocess,packages_root:None,lifecycle:Arc::default(),package_changes:Mutex::default(),
            remote_services:Arc::default(),remote_calls:Arc::default(),resource_references:Mutex::default(),
            file_targets:Mutex::default(),file_resources:Mutex::default(),file_selections:Arc::default(),
            media_cache:Arc::default(),catalog:Arc::default(),domains:None,trusted_ui:Mutex::default(),
            deferred_pending:Arc::default(),host_js_paused:Mutex::default()}
    }
    pub fn shutdown_workers(&self) {
        #[cfg(any(windows,target_os="linux",target_os="macos"))]
        self.subprocess.shutdown();
        self.media_cache.shutdown();
    }
}

#[cfg(test)]
mod tests {
    use super::CoreState;
    use crate::{identity::Binding, models::plugin_host::ErrorCode, plugin_host::{manifest::{self,Trust}, repository, remote::native::CallContext, runtime_log, requests::Deadline, storage::{domain::Domains,sqlite::Control}}};
    use sha2::{Digest,Sha256};
    use std::time::Duration;
    use serde_json::json;

    #[test]
    fn native_host_mounts_sqlite_and_enforces_remote_revocation_without_tauri() {
        let root=std::env::temp_dir().join(format!("mono-native-host-test-{}",uuid::Uuid::new_v4()));
        std::fs::create_dir(&root).unwrap();
        let domains=Domains::open(&root).unwrap();
        let core=CoreState::new(root.join("plugin-packages"),domains.clone()).unwrap();
        let deadline=Deadline::after(Duration::from_secs(5));
        let control=Control::new(deadline);
        // Empty fixture database is owned by this one host; real music and user data are not read.
        assert!(crate::plugin_host::library_remote::repository::library_domain::read(&domains,crate::plugin_host::library_remote::repository::library_domain::List::All,&control).unwrap().is_empty());
        let consumer_src=include_bytes!("../../../mono-web/src/plugins/runtime-log/package.json");
        let manifest=manifest::parse(consumer_src,Trust::Builtin,env!("CARGO_PKG_VERSION")).unwrap();
        let revision=format!("{:x}",Sha256::digest(consumer_src));
        repository::install(&domains,&manifest,&revision,Trust::Builtin).unwrap();
        repository::authorize(&domains,&manifest.id,&revision,&manifest.permissions).unwrap();
        let mut life=core.lifecycle.lock().unwrap();
        let instance=life.start(&manifest.id,&revision,manifest.permissions.iter().cloned().collect()).unwrap();
        life.ready(&manifest.id,&instance.instance_id).unwrap();
        let consumer=Binding{plugin_id:manifest.id,revision,instance_id:instance.instance_id};
        let mut registry=core.remote_services.lock().unwrap();
        let provider=runtime_log::mount(root.join("logs"),&core.lifecycle,&core.remote_services,&domains,&mut life,&mut registry).unwrap();
        let access=registry.capture_by_service(&domains,&life,&consumer,"panel",runtime_log::SERVICE,"snapshot").unwrap();
        let endpoint=registry.rust_endpoint(&access).unwrap();
        let ticket=core.remote_calls.start(&consumer,"panel","native-fixture","fixture").unwrap();
        drop(registry);drop(life);
        let context=CallContext{access:&access,deadline,ticket:&ticket};
        let result=endpoint.call(json!({}),&context).unwrap();
        assert_eq!(result["entries"],json!([]));
        let mut life=core.lifecycle.lock().unwrap();
        life.request_stop(&provider.plugin_id,&provider.instance_id).unwrap();
        life.stopped(&provider.plugin_id,&provider.instance_id).unwrap();
        drop(life);
        assert_eq!(context.check().unwrap_err().code,ErrorCode::PluginDisabled);
        drop(ticket);runtime_log::shutdown();core.shutdown_workers();
        domains.close(&control).unwrap();drop(core);drop(domains);
        // The directory is a unique fixture created above, not the user's data root.
        let _=std::fs::remove_dir_all(root);
    }
}
