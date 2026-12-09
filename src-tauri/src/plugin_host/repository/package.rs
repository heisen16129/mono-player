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
#[cfg(test)]
mod tests {
 #[test]
 fn invalid_package_does_not_hide_valid_package() {
  let row=|raw:String| (raw,"a".repeat(64),"builtin".into(),"disabled".into(),1,"[]".into());
  let valid=String::from_utf8(include_bytes!("../file_operations/manifest.json").to_vec()).unwrap();
  let result=super::decode_list(vec![row("{invalid".into()),row(valid)]);
  assert_eq!(result.len(),1);assert_eq!(result[0].manifest.id,"mono.file-operations-host-service");
 }
}
