//! Native identity and installation trust; constructed exclusively by validated host paths.
#[derive(Debug,Clone, Copy, PartialEq, Eq,serde::Serialize)]
#[serde(rename_all="kebab-case")]
pub enum Trust {
    Builtin,
    TrustedExternal,
    Untrusted,
}

// Created by the host after verifying an activation; never deserialized from a request.
#[derive(Debug,Clone)]
pub struct Binding {
    pub plugin_id: String,
    pub instance_id: String,
    pub revision: String,
}

