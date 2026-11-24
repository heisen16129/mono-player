//! Caller module selection is host-owned; RPC parameters never select it.
use crate::{models::plugin_host::{ErrorCode, HostError, Result, Runtime}, plugin_host::{gateway::Binding, lifecycle::Lifecycle, manifest::Trust, repository}};

pub(crate) fn builtin_module(db: &impl crate::plugin_host::repository::Catalog, lifecycle: &Lifecycle, binding: &Binding) -> Result<Option<String>> {
    let instance = lifecycle.authorize(&binding.plugin_id, &binding.instance_id, None)?;
    let package = repository::get(db, &binding.plugin_id)?.ok_or_else(|| HostError::new(ErrorCode::PermissionDenied, "Service consumer is not installed"))?;
    if package.trust != Trust::Builtin { return Ok(None); }
    if package.revision != binding.revision || instance.revision != binding.revision || package.manifest.modules.len() != 1 {
        return Err(HostError::new(ErrorCode::PermissionDenied, "Builtin service consumer identity is invalid"));
    }
    let module = &package.manifest.modules[0];
    let valid = match module.runtime {
        Runtime::Rust => instance.host_owned,
        Runtime::TrustedWeb => !instance.host_owned,
        _ => false,
    };
    if !valid { return Err(HostError::new(ErrorCode::PermissionDenied, "Builtin service consumer runtime is invalid")); }
    Ok(Some(module.id.clone()))
}
