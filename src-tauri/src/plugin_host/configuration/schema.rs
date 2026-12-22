use crate::models::plugin_host::{config::{ConfigField,ConfigSchema,ConfigVisibilityValue},HostError,Result};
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
            ConfigField::String {title,max_length,secret,options,choice_cards,..} => {
                if *max_length == 0 || *max_length > 4096 { return Err(invalid()); }
                if let Some(options) = options {
                    let unique:HashSet<_> = options.iter().map(|option|&option.id).collect();
                    if options.is_empty() || options.len() > 32 || unique.len() != options.len()
                        || options.iter().any(|choice| choice.id.is_empty() || choice.name.trim().is_empty() || choice.name.chars().count()>128 || choice.id.chars().count() > (*max_length).min(128)) { return Err(invalid()); }
                }
                if let Some(cards)=choice_cards {
                    if *secret || cards.glyph.trim().is_empty() || cards.glyph.chars().count()>4
                        || cards.disabled_hint.as_ref().is_some_and(|s|s.trim().is_empty() || s.chars().count()>160)
                        || !options.as_ref().is_some_and(|opts|opts.iter().all(|o|o.swatch.is_some())) {return Err(invalid());}
                    if let Some(condition)=&cards.disabled_when {
                        if !matches!((schema.fields.get(&condition.key), &condition.equals),
                            (Some(ConfigField::Boolean{..}),ConfigVisibilityValue::Boolean(_))) {return Err(invalid());}
                    }
                }
                title
            },
            ConfigField::Number {title,minimum,maximum,range,..} => {
                let number = |value:&serde_json::Number| value.as_f64().filter(|value|value.is_finite()).ok_or_else(invalid);
                let minimum = minimum.as_ref().map(number).transpose()?;
                let maximum = maximum.as_ref().map(number).transpose()?;
                if minimum.zip(maximum).is_some_and(|(min,max)|min > max) { return Err(invalid()); }
                if let Some(range)=range {
                    let (min,max)=minimum.zip(maximum).filter(|(min,max)|min < max && (max-min).is_finite()).ok_or_else(invalid)?;
                    if range.step.as_ref().map(number).transpose()?.is_some_and(|step|step<=0.0 || step>max-min) {return Err(invalid());}
                    if let Some(condition)=&range.visible_when {
                        match (schema.fields.get(&condition.key),&condition.equals) {
                            (Some(ConfigField::Boolean{..}),ConfigVisibilityValue::Boolean(_))=>{},
                            (Some(ConfigField::String{secret:false,max_length,options,..}),ConfigVisibilityValue::String(value))
                                if value.chars().count()<=*max_length && options.as_ref().map_or(true,|items|items.iter().any(|item|item.id==*value))=>{},
                            _=>return Err(invalid()),
                        }
                    }
                }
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
