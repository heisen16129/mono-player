use super::{
    builtins::{self, Activation},
    lifecycle::Lifecycle,
};
use crate::models::plugin_host::{ErrorCode, HostError, Result};
use serde_json::Value;
use std::sync::{Arc,Mutex};
use tauri::{Manager, State, WebviewWindow};

pub(crate) struct HostState {
    #[cfg(any(windows,target_os="linux",target_os="macos"))]
    pub subprocess:Arc<super::subprocess::service::Service>,
    pub packages_root: Option<std::path::PathBuf>,
    pub lifecycle: Arc<Mutex<Lifecycle>>,
    pub node:Arc<super::node::supervisor::Supervisor>,
    pub profile_nodes:Mutex<super::profile::nodes::ManagedNodes>,
    pub active_profile:Mutex<super::profile::ActiveProfile>,
    pub profile_watch:Mutex<Option<super::profile::watch::Subscription>>,
    pub remote_services:Arc<Mutex<super::remote::registry::Registry>>,
    pub remote_calls:Arc<super::remote::calls::Calls>,
    pub resource_references:Mutex<super::remote::resources::Resources>,
    pub reporting:Mutex<Vec<std::sync::Weak<super::reporting::Adapter>>>,
    pub file_targets:Mutex<super::file_operations::Targets>,
    pub file_resources:Mutex<Option<super::storage_files::Resources>>,
    pub file_selections:Arc<Mutex<super::file_operations::Selections>>,
    pub media_cache:Arc<super::remote::media_cache::Cache>,
    pub catalog:Arc<Mutex<Option<super::storage::domain::Domains>>>,
    
    
    pub domains:Option<super::storage::domain::Domains>,
    pub pages:Mutex<super::pages::PageRegistry>,
    pub trusted_ui:Mutex<super::trusted_ui::Registry>,
    pub deferred_pending:super::requests::Pending,
    pub backend:Option<fn(&tauri::AppHandle,&crate::models::plugin_host::Request)->Result<Value>>,
    pub deferred_backend:Option<super::requests::DeferredBackend>,
    pub library_remote_backend:Option<super::remote::builtin::Backend>,
    pub playback_remote_backend:Option<super::remote::builtin::Backend>,
    pub downloads_remote_backend:Option<super::remote::builtin::Backend>,
    pub sleep_timer_remote_backend:Option<super::remote::builtin::Backend>,
    pub sources_remote_backend:Option<super::remote::builtin::Backend>,
    pub track_info_remote_backend:Option<super::remote::builtin::Backend>,
    pub local_lyrics_remote_backend:Option<super::remote::builtin::Backend>,
    pub desktop_remote_backend:Option<super::remote::builtin::Backend>,
}
impl HostState {
    pub fn new_domains(packages_root:std::path::PathBuf,domains:super::storage::domain::Domains)->Result<Self>{
        let mut native_lifecycle=Lifecycle::default();
        super::gateway_runtime::ensure(&domains,&mut native_lifecycle)?;
        let lifecycle=Arc::new(Mutex::new(native_lifecycle));
        let catalog=Arc::new(Mutex::new(Some(domains.clone())));
        let remote_services=Arc::new(Mutex::default());
        let remote_calls=Arc::new(super::remote::calls::Calls::persistent(&domains));
        let own_data=Arc::new(super::node::host_api::OwnData::with_events(&lifecycle,&remote_services,Some(&domains)));
        let quota:Arc<super::runtime_quota::Quota>=Arc::default();let runtime_notifier:Arc<super::runtime_entries::Notifier>=Arc::default();
        let subprocess=Arc::new(super::subprocess::service::Service::default());
        let node=Arc::new(super::node::supervisor::Supervisor::with_runtime(Arc::clone(&lifecycle),own_data,Arc::clone(&quota),Arc::clone(&runtime_notifier),subprocess.clone()));
        let media_cache=Arc::new(super::remote::media_cache::Cache::persistent(&domains,packages_root.clone()));
        super::runtime_maintenance::start(&node,&remote_services,&remote_calls,&media_cache);
        #[cfg(any(windows,target_os="linux",target_os="macos"))]
        super::runtime_maintenance::start_subprocess(&subprocess);
        Ok(Self {
            #[cfg(any(windows,target_os="linux",target_os="macos"))]
            subprocess,
            active_profile:Mutex::default(),
            profile_watch:Mutex::default(),
            profile_nodes:Mutex::default(),
            file_selections:Arc::default(),
            file_targets:Mutex::default(),
            file_resources:Mutex::default(),
            reporting:Mutex::default(),
            packages_root: Some(packages_root),
            node,
            remote_services,
            remote_calls,
            resource_references:Mutex::default(),
            media_cache,
            lifecycle,
            catalog,
            domains:Some(domains),pages:Mutex::default(),trusted_ui:Mutex::default(),deferred_pending:Arc::default(),backend:None,deferred_backend:None,
library_remote_backend:None,playback_remote_backend:None,downloads_remote_backend:None,sleep_timer_remote_backend:None,sources_remote_backend:None,track_info_remote_backend:None,local_lyrics_remote_backend:None,desktop_remote_backend:None,        })
    }
    pub fn unavailable()->Self{
        let lifecycle=Arc::new(Mutex::new(Lifecycle::default()));
        let remote_services=Arc::new(Mutex::default());
        let own=Arc::new(super::node::host_api::OwnData::with_events(&lifecycle,&remote_services,None));
        let quota:Arc<super::runtime_quota::Quota>=Arc::default();let runtime_notifier:Arc<super::runtime_entries::Notifier>=Arc::default();
        let subprocess=Arc::new(super::subprocess::service::Service::default());
        super::runtime_maintenance::start_subprocess(&subprocess);
        let node=Arc::new(super::node::supervisor::Supervisor::with_runtime(lifecycle.clone(),own,quota.clone(),runtime_notifier.clone(),subprocess.clone()));
        Self{subprocess,profile_watch:Mutex::default(),packages_root:None,lifecycle,node,profile_nodes:Mutex::default(),active_profile:Mutex::default(),remote_services,remote_calls:Arc::default(),resource_references:Mutex::default(),reporting:Mutex::default(),file_targets:Mutex::default(),file_resources:Mutex::default(),file_selections:Arc::default(),media_cache:Arc::default(),catalog:Arc::default(),domains:None,pages:Mutex::default(),trusted_ui:Mutex::default(),deferred_pending:Arc::default(),backend:None,deferred_backend:None,
library_remote_backend:None,playback_remote_backend:None,downloads_remote_backend:None,sleep_timer_remote_backend:None,sources_remote_backend:None,track_info_remote_backend:None,local_lyrics_remote_backend:None,desktop_remote_backend:None,        }
    }
}
pub(crate) fn main_window(window:&WebviewWindow)->Result<()>{if window.label()!="main"{return Err(HostError::new(ErrorCode::PermissionDenied,"Main window required"));}Ok(())}
#[tauri::command]
pub(crate) async fn plugin_host_start_page(window:WebviewWindow,plugin_id:String,preview:Option<bool>,settings:Option<bool>)->Result<super::pages::PageActivation>{
    if !matches!(window.label(),"main"|"desktop-lyrics"){return Err(HostError::new(ErrorCode::PermissionDenied,"Page window is not permitted"));}
    let owner_window=window.label().to_owned();let app=window.app_handle().clone();
    tauri::async_runtime::spawn_blocking(move||{
        let state=app.state::<HostState>();let root=state.packages_root.clone().ok_or_else(||HostError::new(ErrorCode::ServiceUnavailable,"Package storage unavailable"))?;
        let catalog=state.catalog.lock().map_err(|_|HostError::new(ErrorCode::Internal,"Storage unavailable"))?;let storage=catalog.as_ref().ok_or_else(||HostError::new(ErrorCode::ServiceUnavailable,"Storage unavailable"))?;
        let services={let lifecycle=state.lifecycle.lock().map_err(|_|HostError::new(ErrorCode::Internal,"Lifecycle unavailable"))?;state.remote_services.lock().map_err(|_|HostError::new(ErrorCode::Internal,"Registry unavailable"))?.available(storage,&lifecycle)?};
        let prepared=super::pages::prepare_with_services(storage,&root,&plugin_id,&services)?;
        let mut life=state.lifecycle.lock().map_err(|_|HostError::new(ErrorCode::Internal,"Lifecycle unavailable"))?;
        let result=state.pages.lock().map_err(|_|HostError::new(ErrorCode::Internal,"Pages unavailable"))?.start_page(&mut life,prepared,&owner_window,preview.unwrap_or(false),settings.unwrap_or(false));result
    }).await.map_err(|_|HostError::new(ErrorCode::Internal,"Page activation failed"))?
}

#[tauri::command]
pub(crate) fn plugin_host_restore_builtins(
    window: WebviewWindow,
) -> Result<()> {
    main_window(&window)?;
    super::host_operations::restore(window.app_handle())
}



#[tauri::command]
pub(crate) async fn plugin_host_bootstrap(
    window: WebviewWindow,
    scope: Option<builtins::BuiltinScope>,
) -> Result<Vec<Activation>> {
    let scope = scope.unwrap_or(builtins::BuiltinScope::Startup);
    super::windows::bootstrap(window.label(), scope)?;
    tauri::async_runtime::spawn_blocking(move || {
        let app = window.app_handle();
        let state = app.state::<HostState>();
        let (activations, profile) = bootstrap_entries(app, &state, scope, None)?;
        if let Some(profile) = profile {
            let result = (|| {
                let packages = state.packages_root.as_ref().ok_or_else(|| HostError::new(ErrorCode::ServiceUnavailable, "Plugin packages are unavailable"))?;
                let cache = app.path().app_cache_dir().map_err(|_| HostError::new(ErrorCode::ServiceUnavailable, "Plugin cache is unavailable"))?.join("plugin-node-programs");
                state.profile_nodes.lock().map_err(|_| HostError::new(ErrorCode::ServiceUnavailable, "Profile runtime is unavailable"))?
                    .reconcile(&state, &profile.nodes, packages, &cache, || super::node::assets::Assets::for_app(app), super::requests::Deadline::after(std::time::Duration::from_secs(30)))
            })();
            if let Err(error) = result { eprintln!("[plugin-host] Node profile reconciliation failed: {:?}", error.code); }
        }
        Ok(activations)
    }).await.map_err(|_| HostError::new(ErrorCode::Internal, "Profile activation task failed"))?
}

pub(crate) fn bootstrap_entries(app: &tauri::AppHandle, state: &HostState, scope: builtins::BuiltinScope, owner: Option<&str>)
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
        let root = app.path().app_data_dir().map_err(|_|HostError::new(ErrorCode::Internal,"Application data directory unavailable"))?;
        let catalog=super::profile::ProfileCatalog::new(root);
        let files=catalog.files(&active_profile.pin(&catalog)?)?;
        let profile = super::profile::resolve(&files, state.domains.as_ref().ok_or_else(||HostError::new(ErrorCode::ServiceUnavailable,"Plugin storage requires recovery"))?, state.packages_root.as_deref(), files.read()?)?;
        use super::profile::packages::CatalogSource;
        builtins::validate_profile_snapshot(&state.domains.as_ref().ok_or_else(||HostError::new(ErrorCode::ServiceUnavailable,"Plugin storage requires recovery"))?.snapshot()?, &profile)?;
        if owner.is_none(){active_profile.pending=None;active_profile.graph=None;}
        Some(profile)
    } else { None };
    if matches!(scope,builtins::BuiltinScope::Desktop | builtins::BuiltinScope::Tray) {
        super::gateway_runtime::ensure(storage,&mut lifecycle)?;
        let backend=state.desktop_remote_backend.ok_or_else(||HostError::new(ErrorCode::ServiceUnavailable,"Desktop backend is unavailable"))?;
        let mut registry=state.remote_services.lock().map_err(|_|HostError::new(ErrorCode::Internal,"Service registry is unavailable"))?;
        super::settings_remote::ensure(app,storage,&mut lifecycle,&mut registry)?;
        super::plugin_manager_service::ensure(app,storage,&mut lifecycle,&mut registry)?;
        super::ui_theme_service::ensure(app,storage,&mut lifecycle,&mut registry)?;
        super::ui_language_service::ensure(app,storage,&mut lifecycle,&mut registry)?;
        super::history_remote::ensure(app,storage,&mut lifecycle,&mut registry)?;
        super::wallpaper_remote::ensure(app,storage,&mut lifecycle,&mut registry)?;

        super::desktop_remote::ensure(storage,&mut lifecycle,&mut registry,super::desktop_remote::implementations(app,backend))?;
    }
    if matches!(scope,builtins::BuiltinScope::Application) {
        let mut registry=state.remote_services.lock().map_err(|_|HostError::new(ErrorCode::Internal,"Service registry is unavailable"))?;
        super::profile::native::mount_for_carrier(app, state, storage, &mut lifecycle, &mut registry, profile.as_ref().expect("application profile was validated"), owner.is_some())?;
        if owner.is_none() { state.pages.lock().map_err(|_| HostError::new(ErrorCode::Internal,"Page resources are unavailable"))?.reset_window(&mut lifecycle,"main")?;
        state.trusted_ui.lock().map_err(|_| HostError::new(ErrorCode::Internal,"UI resources are unavailable"))?.reset(&mut lifecycle)?; }
    }
    let activations = match owner {Some(owner)=>builtins::activate_owner(&mut lifecycle,storage,scope,profile.as_ref(),owner)?,None=>builtins::activate_profile(&mut lifecycle,storage,scope,profile.as_ref())?};
    if let Some(profile)=profile.as_ref().filter(|_|owner.is_none()){super::profile::reload::record(&mut active_profile,profile.clone(),storage,&activations)?;}
    Ok((activations, profile))
}



#[tauri::command]
pub(crate) fn plugin_host_cancel(window:WebviewWindow,state:State<'_,HostState>,plugin_id:String,instance_id:String,request_id:String)->Result<()> {
    super::windows::page_instance(&state,window.label(),&plugin_id,&instance_id)?;
    super::host_operations::cancel(&state,&plugin_id,&instance_id,&request_id)
}
#[tauri::command]
pub(crate) async fn plugin_host_request(
    window: WebviewWindow,
    state: State<'_, HostState>,
    plugin_id: String,
    instance_id: String,
    request: Value,
) -> Result<crate::api_response::ApiResponse<Value>> {
    use crate::api_response::ApiResponse;
    Ok(match super::requests::dispatch(super::host_operations::Caller::Desktop(window), &state, plugin_id, instance_id, request).await {
        Ok(data) => ApiResponse::success(data),
        Err(error) => ApiResponse {
            code: error.code.response_code(), data: error.details,
            ..ApiResponse::error(error.message)
        },
    })
}
#[tauri::command]
pub(crate) fn plugin_host_ready(
    window: WebviewWindow,
    state: State<'_, HostState>,
    plugin_id: String,
    instance_id: String,
) -> Result<()> {
    super::host_operations::transition(&super::host_operations::Caller::Desktop(window), &state, &plugin_id, &instance_id, super::host_operations::Transition::Ready)
}

#[tauri::command]
pub(crate) fn plugin_host_waiting(
    window: WebviewWindow,
    state: State<'_, HostState>,
    plugin_id: String,
    instance_id: String,
) -> Result<()> {
    super::host_operations::transition(&super::host_operations::Caller::Desktop(window), &state, &plugin_id, &instance_id, super::host_operations::Transition::Waiting)
}

#[tauri::command]
pub(crate) fn plugin_host_stop(
    window: WebviewWindow,
    state: State<'_, HostState>,
    plugin_id: String,
    instance_id: String,
) -> Result<()> {
    super::host_operations::transition(&super::host_operations::Caller::Desktop(window), &state, &plugin_id, &instance_id, super::host_operations::Transition::Stop)
}

#[tauri::command]
pub(crate) fn plugin_host_stopped(
    window: WebviewWindow,
    state: State<'_, HostState>,
    plugin_id: String,
    instance_id: String,
) -> Result<()> {
    super::host_operations::transition(&super::host_operations::Caller::Desktop(window), &state, &plugin_id, &instance_id, super::host_operations::Transition::Stopped)
}





