//! Protocol metadata is data only; execution policy remains in the Remote registry.
use crate::models::plugin_host::{HostError, Result};
use serde_json::Value;
use std::collections::HashSet;
fn invalid() -> HostError { HostError::invalid("Invalid MCP export metadata") }
fn text(value: &Value, limit: usize) -> bool { value.as_str().is_some_and(|s| !s.trim().is_empty() && s.len() <= limit && !s.chars().any(char::is_control)) }
pub(crate) fn validate(service: &Value) -> Result<()> {
    let Some(metadata) = service.get("mcp") else { return Ok(()); };
    let object = metadata.as_object().ok_or_else(invalid)?;
    if object.is_empty() || object.keys().any(|key| !matches!(key.as_str(), "tools" | "resources"))
        || serde_json::to_vec(metadata).map_err(|_| invalid())?.len() > 16 * 1024 { return Err(invalid()); }
    let id = service["serviceId"].as_str().ok_or_else(invalid)?;
    let mut names = HashSet::new();
    for kind in ["tools", "resources"] {
        let Some(items) = metadata.get(kind) else { continue; };
        let items = items.as_array().filter(|items| items.len() <= 32).ok_or_else(invalid)?;
        for item in items {
            let fields = item.as_object().ok_or_else(invalid)?;
            let method = item["method"].as_str().ok_or_else(invalid)?;
            let contract = service["methods"].get(method).ok_or_else(invalid)?;
            if !text(&item["description"], 2048)
                || serde_json::to_vec(contract).map_err(|_| invalid())?.len() > 16 * 1024 { return Err(invalid()); }
            if kind == "tools" {
                if !(3..=4).contains(&fields.len()) || fields.keys().any(|key| !matches!(key.as_str(), "name" | "title" | "description" | "method")) { return Err(invalid()); }
                let name = item["name"].as_str().ok_or_else(invalid)?;
                if !name.starts_with(&format!("{id}__")) || name.len() > 128 || !name.bytes().all(|c| c.is_ascii_alphanumeric() || b"._-".contains(&c))
                    || !names.insert(name.to_owned()) || item.get("title").is_some_and(|title| !text(title, 128)) { return Err(invalid()); }
                // MCP tools take object arguments, just like the exported business method.
                if contract["input"]["type"] != "object" { return Err(invalid()); }
            } else {
                if fields.len() != 6 || fields.keys().any(|key| !matches!(key.as_str(), "uri" | "name" | "description" | "mimeType" | "method" | "params"))
                    || !text(&item["name"], 128) || item["mimeType"] != "application/json" { return Err(invalid()); }
                let uri = item["uri"].as_str().ok_or_else(invalid)?;
                if !uri.starts_with(&format!("mono-mcp://{id}/")) || uri.len() > 512 || uri.bytes().any(|c| !c.is_ascii_graphic())
                    || !names.insert(uri.to_owned()) || !item["params"].is_object()
                    || !super::schema::Schema::parse(&contract["input"]).is_some_and(|schema| schema.accepts(&item["params"])) { return Err(invalid()); }
            }
        }
    }
    Ok(())
}
