use crate::api_response::ApiResponse;
use crate::plugin_host::ui_theme_service::models::custom_theme::{CustomTheme, ThemeSnapshot};
use serde_json::{Map, Value, json};
use std::collections::HashSet;
use tauri::AppHandle;

pub(crate) const KEY: &str = "mono-player-custom-themes";
const STARTUP_KEY: &str = "mono-player-startup-theme";

impl CustomTheme {
    pub(crate) fn validate(&mut self) -> Result<(), String> {
        self.id = self.id.trim().to_owned();
        self.name = self.name.trim().to_owned();
        self.author = self.author.trim().to_owned();
        if !self.id.starts_with("custom:") || self.id.len() <= 7 || self.name.is_empty() {
            return Err("主题 ID 或名称无效".into());
        }
        if self.variables.iter().any(|(key, _)| !key.starts_with("--") || key.len() <= 2 || key.chars().any(char::is_whitespace)) {
            return Err("主题样式变量名称无效".into());
        }
        if self.background_opacity.is_some_and(|v| !v.is_finite() || !(0.0..=1.0).contains(&v)) {
            return Err("主题背景透明度必须在 0 到 1 之间".into());
        }
        Ok(())
    }
}

fn snapshot(values: &Map<String, Value>) -> ThemeSnapshot {
    let mut seen = HashSet::new();
    let themes: Vec<CustomTheme> = values.get(KEY).and_then(Value::as_array).into_iter().flatten()
        .filter_map(|value| serde_json::from_value::<CustomTheme>(value.clone()).ok())
        .filter_map(|mut theme| { theme.validate().ok()?; seen.insert(theme.id.clone()).then_some(theme) })
        .collect();
    let selected = values.get(STARTUP_KEY).and_then(Value::as_str).unwrap_or("blueWhite");
    let active_theme = if matches!(selected, "blueWhite" | "pink") || themes.iter().any(|theme| theme.id == selected) { selected } else { "blueWhite" }.to_owned();
    ThemeSnapshot { themes, active_theme }
}


fn save_snapshot(values: &mut Map<String, Value>, state: &ThemeSnapshot) -> Result<(), String> {
    values.insert(KEY.into(), serde_json::to_value(&state.themes).map_err(|e| e.to_string())?);
    values.insert(STARTUP_KEY.into(), json!(state.active_theme));
    Ok(())
}

pub(crate) fn upsert(values: &mut Map<String, Value>, mut theme: CustomTheme, activate: bool) -> Result<ThemeSnapshot, String> {
    theme.validate()?;
    let mut state = snapshot(values);
    state.themes.retain(|item| item.id != theme.id);
    if activate { state.active_theme = theme.id.clone(); }
    state.themes.insert(0, theme);
    save_snapshot(values, &state)?;
    Ok(state)
}

pub(crate) fn remove(values: &mut Map<String, Value>, id: &str) -> Result<ThemeSnapshot, String> {
    let mut state = snapshot(values);
    state.themes.retain(|theme| theme.id != id);
    if state.active_theme == id { state.active_theme = "blueWhite".into(); }
    save_snapshot(values, &state)?;
    Ok(state)
}

fn select(values: &mut Map<String, Value>, id: &str) -> Result<ThemeSnapshot, String> {
    let mut state = snapshot(values);
    if !matches!(id, "blueWhite" | "pink") && !state.themes.iter().any(|theme| theme.id == id) {
        return Err("主题不存在，请重新选择".into());
    }
    state.active_theme = id.into();
    save_snapshot(values, &state)?;
    Ok(state)
}

pub(crate) fn theme_list(app: AppHandle) -> ApiResponse<ThemeSnapshot> {
    ApiResponse::from_result((|| {
        use tauri::Manager;
        use crate::{models::{sqlite_domain::Owner,storage_memory::MemorySlot},plugin_host::{storage::{domain::Domains,sqlite::Control},requests::Deadline}};
        let load=||crate::plugin_host::storage::application::store::read_values(&app).map(|values|snapshot(&values));
        if let Some(domains)=app.try_state::<Domains>(){
            domains.cached(Owner::Host,MemorySlot::Themes,Value::Null,&Control::new(Deadline::after(std::time::Duration::from_secs(5))),||load().map_err(|message|crate::models::plugin_host::HostError::new(crate::models::plugin_host::ErrorCode::ServiceUnavailable,message))).map_err(|error|error.message)
        }else{load()}
    })())
}

pub(crate) fn theme_upsert(app: AppHandle, theme: CustomTheme, activate: bool) -> ApiResponse<ThemeSnapshot> {
    publish(&app,crate::plugin_host::storage::application::store::update_values(&app, |values| upsert(values, theme, activate)))
}

pub(crate) fn theme_remove(app: AppHandle, id: String) -> ApiResponse<ThemeSnapshot> {
    publish(&app,crate::plugin_host::storage::application::store::update_values(&app,|values|remove(values,&id)))
}

pub(crate) fn theme_select(app: AppHandle, id: String) -> ApiResponse<ThemeSnapshot> {
    publish(&app,crate::plugin_host::storage::application::store::update_values(&app, |values| select(values, &id)))
}



fn publish(app:&AppHandle,result:Result<ThemeSnapshot,String>)->ApiResponse<ThemeSnapshot>{
    use tauri::Manager;
    use crate::{models::{sqlite_domain::Owner,storage_memory::MemoryDomain},plugin_host::storage::domain::Domains};
    if result.is_ok(){
        if let Some(domains)=app.try_state::<Domains>(){if let Err(error)=domains.invalidate_memory(Owner::Host,MemoryDomain::Themes){eprintln!("[theme] memory invalidation failed: {error}");}}
        crate::plugin_host::ui_theme_service::changed(app);
    }
    ApiResponse::from_result(result)
}
