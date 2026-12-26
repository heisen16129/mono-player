pub(crate) mod platform;

use super::{gateway::Binding, lifecycle::Lifecycle, remote::{native::{Methods, Method}, registry::{Policies, Registry}}};
use crate::models::plugin_host::{Result};
use serde_json::{json, Value};


pub(crate) fn mount(app: &crate::context::HostContext, db: &impl super::repository::Catalog, life: &mut Lifecycle, registry: &mut Registry) -> Result<Binding> {
    let methods: Methods = [("mono.wallpaper-host-service".into(), ["wallpaper", "readWallpaperMode", "enableWallpaperMode", "disableWallpaperMode", "toggleWallpaperMode", "changeWallpaperMode", "getWallpaperModeState"].into_iter().map(|name| {
        let app = app.clone();
        let handler: Method = std::sync::Arc::new(move |params, context| {
            context.check()?;
            if name=="readWallpaperMode" && !app.has_platform(){return Ok(Value::Bool(false));}
            let caller=&context.access.consumer_binding;
            if name=="getWallpaperModeState"{return Ok(json!(platform::mode_state(&app,&caller.plugin_id)));}
            if name=="changeWallpaperMode"{
                let action=params["action"].as_str().ok_or_else(||crate::models::plugin_host::HostError::invalid("Missing wallpaper action"))?;
                return platform::change_wallpaper(&app,caller.plugin_id.clone(),caller.revision.clone(),action.into(),params["monitor"].as_u64().map(|n|n as usize));
            }
            platform::default_action(&app,&caller.plugin_id,name,params)
        });
        (name.into(), handler)
    }).collect())].into();
    let policies: Policies = [("mono.wallpaper-host-service".into(), [
        ("wallpaper".into(), vec!["services.call".into(), "desktop.wallpaper.open".into()]),
        ("enableWallpaperMode".into(), vec!["services.call".into(), "desktop.wallpaper.open".into()]),
        ("disableWallpaperMode".into(), vec!["services.call".into(), "desktop.wallpaper.open".into()]),
        ("toggleWallpaperMode".into(), vec!["services.call".into(), "desktop.wallpaper.open".into()]),
        ("readWallpaperMode".into(), vec!["services.call".into(), "desktop.window.read".into()]),
        ("changeWallpaperMode".into(), vec!["services.call".into(),"desktop.wallpaper.open".into()]),
        ("getWallpaperModeState".into(), vec!["services.call".into(),"desktop.wallpaper.open".into()]),
    ].into())].into();
    let events: Policies = [("mono.wallpaper-host-service".into(), [("wallpaperChanged".into(), vec!["services.subscribe".into(), "desktop.window.read".into()])].into())].into();
    let mut contract: Value = serde_json::from_slice(include_bytes!("../../../contracts/src/wallpaper-mode-remote.json")).expect("compiled wallpaper contract");
    if !cfg!(windows) {
        if let Some(contributions)=contract["contributions"].as_array_mut(){
            contributions.retain(|entry|entry["extension"]!="mono.shortcuts");
            if contributions.is_empty(){contract.as_object_mut().unwrap().remove("contributions");}
        }
    }
    super::remote::builtin::mount(db, life, registry, include_bytes!("package.json"), &json!([contract]), &policies, &events, methods)
}

pub(crate) fn emit_wallpaper(app: &crate::context::HostContext, active: bool) {
    let Some(host) = app.try_state::<super::commands::HostState>() else { return; };
    if let Ok(mut registry) = host.remote_services.lock() {
        let _ = registry.emit_latest_rust("mono.wallpaper-host-service", "mono.wallpaper-host-service", "wallpaperChanged", &Value::Bool(active));
    };
}
