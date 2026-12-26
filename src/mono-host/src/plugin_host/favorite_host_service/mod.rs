pub const SERVICE: &str = "mono.favorite-host-service";
pub const METHODS: &[(&str, &str)] = &[
    ("play", "library.favorites.play"),
    ("favorites", "library.favorites"),
    ("addFavorite", "library.favorites.add"),
    ("addCurrentFavorite", "library.favorites.addCurrent"),
    ("removeFavorite", "library.favorites.remove"),
];
pub const CHANGED: &str = "favoritesChanged";
use super::{
    commands::HostState, gateway::Binding, library_remote, lifecycle::Lifecycle,
    remote::{builtin, registry::{Policies, Registry}}, repository::Catalog,
};
use crate::models::plugin_host::{ErrorCode, HostError, Request, Result};
use super::remote::native::CallContext;
use serde_json::{json, Value};


const MANIFEST: &[u8] = include_bytes!("package.json");

pub fn mount(app: &crate::context::HostContext, db: &impl Catalog, life: &mut Lifecycle, registry: &mut Registry) -> Result<Binding> {
    let contract: Value = serde_json::from_slice(include_bytes!("../../../contracts/src/favorite-remote.json"))
        .expect("compiled favorite contract");
    let methods: Policies = [(SERVICE.into(), METHODS.iter().map(|(name, operation)| {
        let mut permissions = vec!["services.call".into()];
        let favorite_operation = if *name == "addCurrentFavorite" {
            permissions.push("playback.read".into());
            "library.favorites.add"
        } else { *operation };
        permissions.extend(super::gateway::library_permissions(favorite_operation).unwrap().iter().map(|value| (*value).into()));
        ((*name).into(), permissions)
    }).collect())].into();
    let events: Policies = [(SERVICE.into(), [(CHANGED.into(), vec!["services.subscribe".into(), "favorites.read".into()])].into())].into();
    let implementations = library_remote::service_implementations(app, dispatch, SERVICE, METHODS);
    builtin::mount(db, life, registry, MANIFEST, &json!([contract]), &methods, &events, implementations)
}

fn dispatch(app: &crate::context::HostContext, request: &Request, context: &CallContext<'_>) -> Result<Value> {
    if request.method != "library.favorites.addCurrent" {
        return library_remote::operations::dispatch(app, request, context);
    }
    let current = super::playback_remote::operations::playback_current::dispatch(
        app,
        &Request {
            api_version: request.api_version,
            request_id: request.request_id.clone(),
            method: "playback.current".into(),
            params: json!({}),
        },
        context,
    )?;
    let track = current.get("track").filter(|track| track.is_object())
        .ok_or_else(|| HostError::new(ErrorCode::NotFound, "No current track to favorite"))?;
    library_remote::operations::dispatch(
        app,
        &Request {
            api_version: request.api_version,
            request_id: request.request_id.clone(),
            method: "library.favorites.add".into(),
            params: json!({"track": track}),
        },
        context,
    )
}

pub fn emit_changed(app: &crate::context::HostContext) {
    let Some(host) = app.try_state::<HostState>() else { return; };
    if let Ok(mut registry) = host.remote_services.lock() {
        if let Err(error) = registry.emit_rust(SERVICE, SERVICE, CHANGED, &Value::Null) {
            eprintln!("[favorites] event failed: {:?}", error.code);
        }
    };
}
