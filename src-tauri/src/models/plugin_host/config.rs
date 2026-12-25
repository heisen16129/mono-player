use serde::{Deserialize, Serialize};
use serde_json::Number;
use std::collections::BTreeMap;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub(crate) struct ConfigSchema { pub fields: BTreeMap<String,ConfigField> }

fn default_max_length() -> usize { 256 }

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(tag="type",rename_all="lowercase",deny_unknown_fields)]
pub(crate) enum ConfigField {
    Boolean {
        title:String,
        #[serde(rename="default")] default_value:bool,
        #[serde(rename="showInPluginManager",default,skip_serializing_if="Option::is_none")] show_in_plugin_manager:Option<bool>,
    },
    String {
        title:String,
        #[serde(default,skip_serializing_if="std::ops::Not::not")] secret:bool,
        #[serde(rename="default")] default_value:String,
        #[serde(rename="showInPluginManager",default,skip_serializing_if="Option::is_none")] show_in_plugin_manager:Option<bool>,
        #[serde(rename="maxLength",default="default_max_length")] max_length:usize,
        #[serde(default,skip_serializing_if="Option::is_none")] options:Option<Vec<ConfigOption>>,
        #[serde(rename="choiceCards",default,skip_serializing_if="Option::is_none")] choice_cards:Option<ConfigChoiceCards>,
    },
    Number {
        title:String,
        #[serde(rename="default")] default_value:Number,
        #[serde(rename="showInPluginManager",default,skip_serializing_if="Option::is_none")] show_in_plugin_manager:Option<bool>,
        #[serde(default,skip_serializing_if="Option::is_none")] minimum:Option<Number>,
        #[serde(default,skip_serializing_if="Option::is_none")] maximum:Option<Number>,
        #[serde(default,skip_serializing_if="Option::is_none")] range:Option<ConfigRangePresentation>,
    },
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all="camelCase",deny_unknown_fields)]
pub(crate) struct ConfigRangePresentation {
    #[serde(default,skip_serializing_if="Option::is_none")] pub step:Option<Number>,
    #[serde(default,skip_serializing_if="Option::is_none")] pub unit:Option<ConfigRangeUnit>,
    #[serde(default,skip_serializing_if="Option::is_none")] pub visible_when:Option<ConfigVisibility>,
}
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all="lowercase")]
pub(crate) enum ConfigRangeUnit { Percent }
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub(crate) struct ConfigVisibility {
    pub key:String,
    pub equals:ConfigVisibilityValue,
}
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(untagged)]
pub(crate) enum ConfigVisibilityValue { Boolean(bool), String(String) }

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all="camelCase",deny_unknown_fields)]
pub(crate) struct ConfigChoiceCards {
    pub glyph:String,
    #[serde(default,skip_serializing_if="Option::is_none")] pub disabled_when:Option<ConfigVisibility>,
    #[serde(default,skip_serializing_if="Option::is_none")] pub disabled_hint:Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all="lowercase")]
pub(crate) enum ConfigOptionSwatch { Paper, White, Black, Frost, Dots, Hatch, Contour, Check }

#[derive(Serialize)]
#[serde(rename_all="camelCase")]
pub(crate) struct ConfigSnapshot {
    pub package_revision:String,
    pub revision:u64,
    pub value:serde_json::Value,
    pub valid:bool,
}
#[derive(Clone)]
pub(crate) struct ConfigKey {pub id:String,pub package_revision:String}
pub(crate) struct ConfigWrite {pub key:ConfigKey,pub revision:u64,pub value:serde_json::Value}
#[derive(Clone)]
pub(crate) enum ConfigRuntime {Browser,HostJs}
pub(crate) struct RuntimeConfigKey {pub key:ConfigKey,pub runtime:ConfigRuntime}
pub(crate) struct RuntimeConfigWrite {pub context:RuntimeConfigKey,pub claimed_revision:String,pub revision:u64,pub value:serde_json::Value}


#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub(crate) struct ConfigOption {
    pub id:String,pub name:String,pub available:bool,
    #[serde(default,skip_serializing_if="Option::is_none")] pub swatch:Option<ConfigOptionSwatch>,
}
