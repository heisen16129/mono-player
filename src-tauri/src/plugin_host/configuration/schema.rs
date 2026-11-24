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
            ConfigField::String {title,max_length,choices,..} => {
                if *max_length == 0 || *max_length > 4096 { return Err(invalid()); }
                if let Some(choices) = choices {
                    let unique:HashSet<_> = choices.iter().collect();
                    if choices.is_empty() || choices.len() > 32 || unique.len() != choices.len()
                        || choices.iter().any(|choice| choice.chars().count() > (*max_length).min(128)) { return Err(invalid()); }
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
            ConfigField::String {max_length,choices,..} => value.as_str().is_some_and(|text| text.chars().count() <= *max_length
                && choices.as_ref().map_or(true,|choices| choices.iter().any(|choice| choice == text))),
            ConfigField::Number {minimum,maximum,..} => value.as_f64().is_some_and(|number| number.is_finite()
                && minimum.as_ref().map_or(true,|min| min.as_f64().is_some_and(|min|number >= min))
                && maximum.as_ref().map_or(true,|max| max.as_f64().is_some_and(|max|number <= max))),
        };
        if !valid { return Err(invalid()); }
    }
    Ok(())
}
