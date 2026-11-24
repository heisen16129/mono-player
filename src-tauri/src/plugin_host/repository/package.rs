use super::Package;
use crate::{models::{plugin_host::{DesiredState,ErrorCode,HostError,Result},sqlite_domain::StoredPackageRow},plugin_host::manifest::{Trust,parse}};
pub(crate) fn decode((raw,revision,trust,desired,data_version,grants):StoredPackageRow)->Result<Package>{
    let trust = match trust.as_str() {
        "builtin" => Trust::Builtin,
        "trusted-external" => Trust::TrustedExternal,
        _ => Trust::Untrusted,
    };
    let manifest = parse(raw.as_bytes(), trust, env!("CARGO_PKG_VERSION"))?;
    let grants: Vec<String> =
        serde_json::from_str(&grants).map_err(|_| HostError::invalid("Invalid stored grants"))?;
    if grants
        .iter()
        .any(|grant| !manifest.permissions.contains(grant))
    {
        return Err(HostError::new(
            ErrorCode::PermissionDenied,
            "Stored grant exceeds declared permissions",
        ));
    }
    Ok(Package {
        manifest,
        trust,
        revision,
        desired: if desired == "enabled" {
            DesiredState::Enabled
        } else {
            DesiredState::Disabled
        },
        data_version,
        grants,
    })
}
