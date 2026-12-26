use super::{
    builtins::{self, Activation},
};
use crate::models::plugin_host::{ErrorCode, HostError, Result};
use std::sync::Mutex;


pub struct HostState {
    pub core: std::sync::Arc<crate::plugin_host::CoreState>,
    pub active_profile:Mutex<super::profile::ActiveProfile>,
    pub profile_watch:Mutex<Option<super::profile::watch::Subscription>>,
    pub reporting:Mutex<Vec<std::sync::Weak<super::reporting::Adapter>>>,
    
    
    pub library_remote_backend:Option<super::remote::builtin::Backend>,
    pub playback_remote_backend:Option<super::remote::builtin::Backend>,
    pub downloads_remote_backend:Option<super::remote::builtin::Backend>,
    pub sleep_timer_remote_backend:Option<super::remote::builtin::Backend>,
    pub sources_remote_backend:Option<super::remote::builtin::Backend>,
    pub track_info_remote_backend:Option<super::remote::builtin::Backend>,
    pub local_lyrics_remote_backend:Option<super::remote::builtin::Backend>,
    pub desktop_remote_backend:Option<super::remote::builtin::Backend>,
}
impl std::ops::Deref for HostState {
    type Target=crate::plugin_host::CoreState;
    fn deref(&self)->&Self::Target { &self.core }
}
impl HostState {
    fn from_core(core:crate::plugin_host::CoreState)->Self {
        Self {core:std::sync::Arc::new(core),
            active_profile:Default::default(),
            profile_watch:Default::default(),
            reporting:Default::default(),
            library_remote_backend:Default::default(),
            playback_remote_backend:Default::default(),
            downloads_remote_backend:Default::default(),
            sleep_timer_remote_backend:Default::default(),
            sources_remote_backend:Default::default(),
            track_info_remote_backend:Default::default(),
            local_lyrics_remote_backend:Default::default(),
            desktop_remote_backend:Default::default()
        }
    }
    pub fn new_domains(packages_root:std::path::PathBuf,domains:super::storage::domain::Domains)->Result<Self>{
        Ok(Self::from_core(crate::plugin_host::CoreState::new(packages_root,domains)?))
    }
    pub fn unavailable()->Self{Self::from_core(crate::plugin_host::CoreState::unavailable())}
}
pub fn bootstrap_entries(app: &crate::context::HostContext, state: &HostState, scope: builtins::BuiltinScope, owner: Option<&str>, web_profile: Option<&str>, window:Option<&str>)
    -> Result<(Vec<Activation>, Option<super::profile::Profile>)> {
    let mut active_profile=state.active_profile.lock().map_err(|_|HostError::new(ErrorCode::Internal,"Profile state is unavailable"))?;
    if owner.is_none() && matches!(scope,builtins::BuiltinScope::Application){active_profile.pending=None;}
    let storage = state
        .catalog
        .lock()
        .map_err(|_| HostError::new(ErrorCode::Internal, "Host storage is unavailable"))?;
    let mut lifecycle = state
        .lifecycle
        .lock()
        .map_err(|_| HostError::new(ErrorCode::Internal, "Host state is unavailable"))?;
    let storage = storage.as_ref().ok_or_else(|| {
        HostError::new(
            ErrorCode::ServiceUnavailable,
            "Plugin storage requires recovery",
        )
    })?;
    let profile = if matches!(scope, builtins::BuiltinScope::Application) {
        let root = crate::paths::data(app.paths()).map_err(|_|HostError::new(ErrorCode::Internal,"Application data directory unavailable"))?;
        let catalog=super::profile::ProfileCatalog::new(root);
        let files = if owner.is_some() {
            let name = web_profile.filter(|name| super::profile::web_names().contains(name)).unwrap_or("all");
            catalog.web_files(name)?
        } else {
            catalog.files(&active_profile.pin(&catalog)?)?
        };
        let document=files.read_document()?;
        let profile = super::profile::resolve(&files, state.domains.as_ref().ok_or_else(||HostError::new(ErrorCode::ServiceUnavailable,"Plugin storage requires recovery"))?, state.packages_root.as_deref(), document)?;
        use super::profile::packages::CatalogSource;
        builtins::validate_profile_snapshot(&state.domains.as_ref().ok_or_else(||HostError::new(ErrorCode::ServiceUnavailable,"Plugin storage requires recovery"))?.snapshot()?, &profile)?;
        if owner.is_none(){active_profile.pending=None;active_profile.graph=None;}
        Some(profile)
    } else { None };
    if matches!(scope,builtins::BuiltinScope::Desktop | builtins::BuiltinScope::Tray) {
        let mut registry=state.remote_services.lock().map_err(|_|HostError::new(ErrorCode::Internal,"Service registry is unavailable"))?;
        // Auxiliary windows request existing provider IDs, never a separate set
        // of constructors or a new instance for an already running service.
        for id in ["mono.gateway-host-service", "mono.settings-host-service", "mono.plugin-manager-host-service",
            "mono.ui-theme-host-service", "mono.ui-language-host-service", "mono.search-history-host-service",
            "mono.wallpaper-engine-host-service", "mono.desktop-lyrics-host-service"] {
            super::profile::native::ensure(app,state,storage,&mut lifecycle,&mut registry,id)?;
        }
    }
    if matches!(scope,builtins::BuiltinScope::Application) {
        let mut registry=state.remote_services.lock().map_err(|_|HostError::new(ErrorCode::Internal,"Service registry is unavailable"))?;
        super::profile::native::mount_for_profile(app, state, storage, &mut lifecycle, &mut registry, profile.as_ref().expect("application profile was validated"))?;
        super::profile::native::ensure(app, state, storage, &mut lifecycle, &mut registry, "mono.interface-switch-host-service")?;
        if owner.is_none() { state.trusted_ui.lock().map_err(|_| HostError::new(ErrorCode::Internal,"UI resources are unavailable"))?.reset_window(&mut lifecycle,window.ok_or_else(||HostError::invalid("Native window required"))?)?; }
    }
    let activations = match owner {Some(owner)=>builtins::activate_owner(&mut lifecycle,storage,scope,profile.as_ref(),owner)?,None=>builtins::activate_profile(&mut lifecycle,storage,scope,profile.as_ref(),window.ok_or_else(||HostError::invalid("Native window required"))?)?};
    if let Some(profile)=profile.as_ref().filter(|_|owner.is_none()){super::profile::reload::record(&mut active_profile,profile.clone(),storage,&activations)?;}
    Ok((activations, profile))
}



