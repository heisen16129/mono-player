use super::Package;
use crate::{models::{plugin_host::{DesiredState,ErrorCode,HostError,Result},sqlite_domain::StoredPackageRow},plugin_host::manifest::{Trust,parse}};
pub(crate) fn decode((raw,revision,trust,desired,data_version,grants):StoredPackageRow)->Result<Package>{
    let trust = match trust.as_str() {
        "builtin" => Trust::Builtin,
        "trusted-external" => Trust::TrustedExternal,
        _ => Trust::Untrusted,
    };
    // The old label is migrated only in already-installed host-owned rows.
    // Never accept it as a new manifest or infer trust from a module label.
    let manifest = if trust == Trust::Builtin && raw.contains("\"trusted-web\"") {
        let mut stored: serde_json::Value = serde_json::from_str(&raw).map_err(|_| HostError::invalid("Invalid stored builtin manifest"))?;
        for module in stored["modules"].as_array_mut().into_iter().flatten() {
            if module["runtime"].as_str() == Some("trusted-web") {
                module["runtime"] = "client".into();
            }
        }
        parse(&serde_json::to_vec(&stored).map_err(|_| HostError::invalid("Invalid stored builtin manifest"))?, trust, env!("CARGO_PKG_VERSION"))?
    } else {
        parse(raw.as_bytes(), trust, env!("CARGO_PKG_VERSION"))?
    };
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

// A stale or damaged package must not prevent management of valid packages.
pub(crate) fn decode_list(rows:Vec<StoredPackageRow>)->Vec<Package> {
    rows.into_iter().filter_map(|row| {
        let id=serde_json::from_str::<serde_json::Value>(&row.0).ok().and_then(|value|value["id"].as_str().map(str::to_owned)).unwrap_or_else(||"unknown".into());
        match decode(row) {
            Ok(package)=>Some(package),
            Err(error)=>{eprintln!("[plugin-catalog] skipped invalid package id={id}: {}. Reinstall a current package.",error.message);None},
        }
    }).collect()
}
