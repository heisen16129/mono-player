use crate::{context::HostContext,models::plugin_host::{DesiredState,ErrorCode,HostError,Result},plugin_host::{commands::HostState,repository}};
use serde_json::{json,Value};
fn unavailable(message:impl Into<String>)->HostError{HostError::new(ErrorCode::ServiceUnavailable,message)}
fn authorize(state: &HostState, plugin: &str, revision: &str) -> Result<()> {
    let catalog = state.catalog.lock().map_err(|_| unavailable("插件目录不可用"))?;
    let catalog = catalog.as_ref().ok_or_else(|| unavailable("插件目录不可用"))?;
    let package = repository::get(catalog, plugin)?.ok_or_else(|| unavailable("壁纸插件未安装"))?;
    if package.revision != revision || package.desired != DesiredState::Enabled
        || package.data_version != package.manifest.data_version
        || !package.grants.iter().any(|grant| grant == "desktop.wallpaper.open")
    {
        return Err(HostError::new(ErrorCode::PermissionDenied, "壁纸插件未获得授权"));
    }
    Ok(())
}

pub(crate) fn change_wallpaper(app:&HostContext,plugin_id:String,revision:String,action:String,monitor:Option<usize>)->Result<Value>{authorize(&app.state::<HostState>(),&plugin_id,&revision)?;app.platform_call("wallpaperMode.change",json!({"pluginId":plugin_id,"revision":revision,"action":action,"monitor":monitor}))}
pub(crate) fn close_for(app:&HostContext,plugin:&str,revision:&str)->Result<()>{if app.has_platform(){app.platform_call("wallpaperMode.closeFor",json!({"pluginId":plugin,"revision":revision}))?;}Ok(())}

fn active_plugin(app:&HostContext)->Option<String>{app.platform_call("wallpaperMode.active",Value::Null).ok()?.as_str().map(str::to_owned)}
/// A caller-scoped state query used by any authorized wallpaper provider.
pub(super) fn mode_state(app:&HostContext,owner:&str)->&'static str{
    if !cfg!(windows)||!app.has_platform(){return "unavailable";}
    match app.platform_call("wallpaperMode.active",Value::Null){Ok(Value::Null)=>"available",Ok(Value::String(id)) if id==owner=>"active",Ok(Value::String(_))=>"busy",_=>"unavailable"}
}

/// Any enabled, authorized Client may declare the wallpaper.mode provider slot.
fn provider_order(package:&repository::Package)->Option<i32>{
    use crate::models::plugin_host::{PackageSlotKind,PackageSlotView,Runtime};
    if package.desired!=DesiredState::Enabled || package.data_version!=package.manifest.data_version
        || !package.grants.iter().any(|grant|grant=="desktop.wallpaper.open")
        || (package.trust!=super::super::manifest::Trust::Builtin && !package.grants.iter().any(|grant|grant==super::super::trusted_ui::EXECUTE)){return None;}
    package.manifest.modules.iter().filter(|module|module.runtime==Runtime::Client)
        .flat_map(|module|&module.ui_slots)
        .filter(|slot|slot.slot=="wallpaper.mode"&&slot.kind==PackageSlotKind::Single&&slot.view==PackageSlotView::Label)
        .map(|slot|slot.order.unwrap_or(100)).min()
}
#[derive(Clone,Debug,PartialEq,Eq)]
struct Provider{id:String,revision:String,order:i32}
fn resolve_provider(providers:&[Provider],caller:&str,active:Option<&str>)->Option<Provider>{
    // A provider's own action is scoped to itself. A global action (e.g. a
    // shortcut) operates on the active owner, otherwise on the declared default.
    providers.iter().find(|p|p.id==caller).or_else(||{
        active.and_then(|id|providers.iter().find(|p|p.id==id))
    }).or_else(||providers.iter().min_by(|a,b|(a.order,&a.id).cmp(&(b.order,&b.id)))).cloned()
}

pub(super) fn default_action(app:&HostContext,caller:&str,name:&str,params:Value)->Result<Value>{
    let active=active_plugin(app);
    if name=="readWallpaperMode"{return Ok(Value::Bool(active.is_some()));}
    if !cfg!(windows)||!app.has_platform(){return Ok(json!({"supported":false,"active":false}));}
    let state=app.state::<HostState>();
    let mut providers:Vec<_>=super::super::catalog_management::list(&state)?.into_iter().filter_map(|p|{
        let order=provider_order(&p)?;
        Some(Provider{id:p.manifest.id,revision:p.revision,order})
    }).collect();
    // Active mode might have been opened directly by another authorized
    // provider. A global close must still target the actual owner.
    if let Some(id)=active.as_deref().filter(|id|!providers.iter().any(|p|p.id==*id)){
        let catalog=state.catalog.lock().map_err(|_|unavailable("Plugin catalog unavailable"))?;
        if let Some(p)=repository::get(catalog.as_ref().ok_or_else(||unavailable("Plugin catalog unavailable"))?,id)?{
            providers.push(Provider{id:p.manifest.id,revision:p.revision,order:i32::MAX});
        }
    }
    let Some(provider)=resolve_provider(&providers,caller,active.as_deref()) else{
        return Err(unavailable("No authorized wallpaper provider is available"));
    };
    let owned=active.as_deref()==Some(provider.id.as_str());
    let enabled=match name{"enableWallpaperMode"=>Some(true),"disableWallpaperMode"=>Some(false),"toggleWallpaperMode"=>Some(!owned),_=>params["enabled"].as_bool()};
    if let Some(enabled)=enabled.filter(|value|*value!=owned){
        change_wallpaper(app,provider.id,provider.revision,if enabled{"open"}else{"close"}.into(),None)?;
    }
    Ok(json!({"supported":true,"active":active_plugin(app).is_some()}))
}

#[cfg(test)]
mod tests{
    use super::*;
    fn provider(id:&str,order:i32)->Provider{Provider{id:id.into(),revision:"a".repeat(64),order}}
    #[test]
    fn global_action_uses_default_and_current_owner_while_provider_uses_itself(){
        let p=vec![provider("org.example.default",0),provider("org.example.other",100)];
        assert_eq!(resolve_provider(&p,"shortcut",None).unwrap().id,"org.example.default");
        assert_eq!(resolve_provider(&p,"shortcut",Some("org.example.other")).unwrap().id,"org.example.other");
        assert_eq!(resolve_provider(&p,"org.example.default",Some("org.example.other")).unwrap().id,"org.example.default");
        assert!(resolve_provider(&[],"shortcut",None).is_none());
    }
}
