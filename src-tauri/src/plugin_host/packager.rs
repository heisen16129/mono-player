//! Developer packaging only. Installation and authorization remain separate.
use super::storage_files::{local as fs,TaskFiles};
use super::{manifest,package};
use crate::models::plugin_host::{ErrorCode,HostError,Result};
use sha2::{Digest,Sha256};
use std::{collections::{BTreeMap,HashSet},io::{Cursor,Read,Write},path::Path};

pub(crate) struct BuiltPackage { pub plugin_id:String,pub revision:String,pub bytes:Vec<u8> }
fn invalid(message:&str) -> HostError { HostError::invalid(message) }
fn io_error(_:std::io::Error) -> HostError { HostError::new(ErrorCode::ServiceUnavailable,"Cannot read or write plugin package") }
fn ordinary(metadata:&fs::Metadata) -> bool {
    if metadata.file_type().is_symlink() { return false; }
    #[cfg(windows)] {
        use std::os::windows::fs::MetadataExt;
        if metadata.file_attributes() & 0x400 != 0 { return false; }
    }
    metadata.is_file() || metadata.is_dir()
}

pub(crate) fn build(source:&Path) -> Result<BuiltPackage> {
    let metadata = fs::symlink_metadata(source).map_err(io_error)?;
    if !metadata.is_dir() || !ordinary(&metadata) { return Err(invalid("Package source must be a regular directory")); }
    let mut files = BTreeMap::new();
    let mut names = HashSet::new();
    let mut total = 0;
    let scope=TaskFiles::read_scope(source.to_path_buf()).map_err(io_error)?;
    scope.walk_entries(|path,metadata|{
        if path==source{return Ok(());}
        let name=path.strip_prefix(source).map_err(|_|"Invalid source path")?.components().map(|part|part.as_os_str().to_str().ok_or("Package paths must be Unicode")).collect::<std::result::Result<Vec<_>,_>>()?.join("/");
        if !manifest::valid_path(&name) || !names.insert(name.to_lowercase()) || names.len()>=package::MAX_ENTRIES{return Err("Unsafe, duplicate or excessive package paths".into());}
        if name.eq_ignore_ascii_case("integrity.json"){return Err("integrity.json is generated; remove it from the source directory".into());}
        if !ordinary(metadata){return Err("Links and special files cannot be packaged".into());}
        if metadata.is_dir(){return Ok(());}
        if metadata.len()>package::MAX_FILE || total+metadata.len()>package::MAX_TOTAL{return Err("Package source exceeds size limit".into());}
        let mut bytes=Vec::new();scope.open(path).map_err(|error|error.to_string())?.take(package::MAX_FILE+1).read_to_end(&mut bytes).map_err(|error|error.to_string())?;
        if bytes.len() as u64!=metadata.len(){return Err("Package source changed while reading".into());}
        total+=bytes.len() as u64;files.insert(name,bytes);Ok(())
    }).map_err(HostError::invalid)?;
    let hashes:BTreeMap<_,_> = files.iter().map(|(name,bytes)|(name,format!("{:x}",Sha256::digest(bytes)))).collect();
    let integrity = serde_json::to_vec(&serde_json::json!({"algorithm":"sha256","files":hashes}))
        .map_err(|_|invalid("Cannot encode package integrity"))?;
    files.insert("integrity.json".into(),integrity);
    let mut writer = zip::ZipWriter::new(Cursor::new(Vec::new()));
    let options = zip::write::SimpleFileOptions::default().compression_method(zip::CompressionMethod::Stored)
        .last_modified_time(zip::DateTime::default()).unix_permissions(0o644);
    for (name,bytes) in files {
        writer.start_file(name,options).map_err(|_|invalid("Cannot create package entry"))?;
        writer.write_all(&bytes).map_err(io_error)?;
    }
    let bytes = writer.finish().map_err(|_|invalid("Cannot finish package archive"))?.into_inner();
    // Packaging can describe privileged Node modules, but establishes no trust
    // or execution grant. Installation separately checks the compiled pins.
    let inspected = package::inspect(&bytes,manifest::Trust::TrustedExternal,env!("CARGO_PKG_VERSION"))?;
    Ok(BuiltPackage {plugin_id:inspected.manifest.id,revision:inspected.revision,bytes})
}

pub(crate) fn write(source:&Path,destination:&Path) -> Result<BuiltPackage> {
    if destination.extension().and_then(|value|value.to_str()) != Some("mono-plugin") {
        return Err(invalid("Output must use .mono-plugin extension"));
    }
    let parent = destination.parent().filter(|path|!path.as_os_str().is_empty()).unwrap_or(Path::new("."));
    if fs::canonicalize(parent).map_err(io_error)?.starts_with(fs::canonicalize(source).map_err(io_error)?) {
        return Err(invalid("Package output must be outside the source directory"));
    }
    let package = build(source)?;
    let scope=TaskFiles::read_scope(destination.parent().ok_or_else(||invalid("Invalid output directory"))?.to_path_buf()).map_err(io_error)?;
    let mut output=scope.begin().map_err(io_error)?;
    output.write_all(&package.bytes).map_err(io_error)?;
    output.publish_into(destination).map_err(io_error)?;
    Ok(package)
}


