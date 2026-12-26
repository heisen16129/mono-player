//! Offline developer tool; does not start Tauri or open application data.
#![allow(dead_code, unused_imports)]
#[path="../../../src/mono-host/src/models/plugin_host.rs"]
pub(crate) mod host_models;
mod models { pub(crate) use crate::host_models as plugin_host; pub(crate) type Track=serde_json::Value; pub(crate) type TrackLyrics=serde_json::Value; }
#[path="../../../src/mono-host/src/manifest.rs"] mod manifest;
#[path="../../../src/mono-host/src/config_schema.rs"] mod config_schema;
#[path="../../../src/mono-host/src/identity.rs"] mod identity;
#[path="../../../src/mono-host/src/identifiers.rs"] mod identifiers;
#[path="../../../src/mono-host/src/plugin_host/package.rs"] mod package;
mod packager;
#[path="../../../src/mono-host/src/plugin_host/ui_build.rs"] mod ui_build;
#[path="../../../src/mono-host/src/plugin_host/file_operations/managed.rs"] mod managed_files;
mod file_operations {
    pub(crate) use crate::managed_files::{ManagedDirectory, ManagedFile};
    pub(crate) fn worker_scope(root: std::path::PathBuf, lease: std::sync::Weak<std::sync::atomic::AtomicBool>) -> ManagedDirectory {
        ManagedDirectory::issued(root, lease)
    }
    pub(crate) fn reveal_file(_: &std::path::Path) -> Result<(), String> {
        Err("Offline packaging does not open platform windows".into())
    }
}
mod storage_files;

fn main() {
    let args:Vec<_> = std::env::args_os().skip(1).collect();
    if args.len() != 2 {
        eprintln!("Usage: mono-plugin-pack <source-directory> <output.mono-plugin>");
        std::process::exit(2);
    }
    match packager::write(std::path::Path::new(&args[0]),std::path::Path::new(&args[1])) {
        Ok(package) => println!("{}\nSHA-256 {}\n{} bytes",package.plugin_id,package.revision,package.bytes.len()),
        Err(error) => { eprintln!("{}",error.message); std::process::exit(1); },
    }
}
