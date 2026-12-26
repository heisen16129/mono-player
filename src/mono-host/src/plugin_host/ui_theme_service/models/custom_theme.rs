use serde::{Deserialize, Serialize};
use std::collections::HashMap;

#[derive(Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CustomTheme {
    pub id: String,
    pub name: String,
    pub author: String,
    pub variables: HashMap<String, String>,
    pub preview: Option<String>,
    pub background: Option<String>,
    pub background_opacity: Option<f64>,
}

#[derive(Serialize,Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ThemeSnapshot {
    pub themes: Vec<CustomTheme>,
    pub active_theme: String,
}

