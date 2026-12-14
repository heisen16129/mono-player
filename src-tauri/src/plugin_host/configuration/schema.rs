use crate::models::plugin_host::{config::{ConfigField,ConfigSchema},HostError,Result};
use serde_json::{json,Value};
use std::collections::HashSet;

pub(super) const MAX_CONFIG:usize = 16 * 1024;
fn invalid() -> HostError { HostError::invalid("Invalid plugin configuration") }

pub(crate) fn defaults(schema:&ConfigSchema) -> Value {
    Value::Object(schema.fields.iter().map(|(key,field)| (key.clone(),match field {
        ConfigField::Boolean {default_value,..} => json!(default_value),
        ConfigField::String {default_value,..} => json!(default_value),
        ConfigField::Number {default_value,..} => json!(default_value),
    })).collect())
}

pub(crate) fn validate_schema(schema:&ConfigSchema) -> Result<()> {
    if schema.fields.is_empty() || schema.fields.len() > 32 { return Err(invalid()); }
    for (key,field) in &schema.fields {
        if key.is_empty() || key.len() > 64 || !key.as_bytes()[0].is_ascii_alphabetic()
            || !key.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_') { return Err(invalid()); }
        let title = match field {
            ConfigField::Boolean {title,..} => title,
            ConfigField::String {title,max_length,options,..} => {
                if *max_length == 0 || *max_length > 4096 { return Err(invalid()); }
                if let Some(options) = options {
                    let unique:HashSet<_> = options.iter().map(|option|&option.id).collect();
                    if options.is_empty() || options.len() > 32 || unique.len() != options.len()
                        || options.iter().any(|choice| choice.id.is_empty() || choice.name.trim().is_empty() || choice.name.chars().count()>128 || choice.id.chars().count() > (*max_length).min(128)) { return Err(invalid()); }
                }
                title
            },
            ConfigField::Number {title,minimum,maximum,..} => {
                let number = |value:&serde_json::Number| value.as_f64().filter(|value|value.is_finite()).ok_or_else(invalid);
                let minimum = minimum.as_ref().map(number).transpose()?;
                let maximum = maximum.as_ref().map(number).transpose()?;
                if minimum.zip(maximum).is_some_and(|(min,max)|min > max) { return Err(invalid()); }
                title
            },
        };
        if title.trim().is_empty() || title.chars().count() > 128 { return Err(invalid()); }
    }
    validate_value(schema,&defaults(schema))
}

pub(crate) fn validate_value(schema:&ConfigSchema,value:&Value) -> Result<()> {
    let input = value.as_object().ok_or_else(invalid)?;
    if input.len() != schema.fields.len() || serde_json::to_vec(value).map_err(|_|invalid())?.len() > MAX_CONFIG { return Err(invalid()); }
    for (key,field) in &schema.fields {
        let value = input.get(key).ok_or_else(invalid)?;
        let valid = match field {
            ConfigField::Boolean {..} => value.is_boolean(),
            ConfigField::String {max_length,options,..} => value.as_str().is_some_and(|text| text.chars().count() <= *max_length
                && options.as_ref().map_or(true,|options| options.iter().any(|option| option.id == text && option.available))),
            ConfigField::Number {minimum,maximum,..} => value.as_f64().is_some_and(|number| number.is_finite()
                && minimum.as_ref().map_or(true,|min| min.as_f64().is_some_and(|min|number >= min))
                && maximum.as_ref().map_or(true,|max| max.as_f64().is_some_and(|max|number <= max))),
        };
        if !valid { return Err(invalid()); }
    }
    Ok(())
}

#[cfg(test)]
mod option_tests {
 use super::*;
 fn schema()->ConfigSchema {serde_json::from_value(json!({"fields":{"quality":{"type":"string","title":"Quality","default":"320","options":[{"id":"320","name":"High","available":true},{"id":"999","name":"Lossless","available":false}]}}})).unwrap()}
 #[test] fn options_validate_ids_and_availability(){let s=schema();assert!(validate_schema(&s).is_ok());assert!(validate_value(&s,&json!({"quality":"999"})).is_err());assert!(validate_value(&s,&json!({"quality":"unknown"})).is_err());}
 #[test] fn unavailable_default_is_rejected(){let mut s=schema();if let ConfigField::String{default_value,..}=s.fields.get_mut("quality").unwrap(){*default_value="999".into();}assert!(validate_schema(&s).is_err());}
 #[test] fn presentation_flag_round_trips_without_affecting_config_values() {
    let fields = json!({"fields":{
        "enabled":{"type":"boolean","title":"Toggle","default":true,"showInPluginManager":false},
        "name":{"type":"string","title":"Name","default":"","showInPluginManager":true},
        "threshold":{"type":"number","title":"Threshold","default":5,"showInPluginManager":false},
        "legacy":{"type":"string","title":"Old field","default":"unchanged"}
    }});
    let schema:ConfigSchema = serde_json::from_value(fields).unwrap();
    let normalized = serde_json::to_value(&schema).unwrap();
    assert_eq!(normalized["fields"]["enabled"]["showInPluginManager"],json!(false));
    assert_eq!(normalized["fields"]["name"]["showInPluginManager"],json!(true));
    assert_eq!(normalized["fields"]["threshold"]["showInPluginManager"],json!(false));
    assert!(normalized["fields"]["legacy"].get("showInPluginManager").is_none());
    assert_eq!(defaults(&schema),json!({"enabled":true,"name":"","threshold":5,"legacy":"unchanged"}));
    assert!(validate_value(&schema,&json!({"enabled":false,"name":"n","threshold":9,"legacy":"old"})).is_ok());
 }
 #[test] fn old_enum_structure_is_rejected(){assert!(serde_json::from_value::<ConfigSchema>(json!({"fields":{"quality":{"type":"string","title":"Quality","default":"320","enum":["320"]}}})).is_err());}
}
