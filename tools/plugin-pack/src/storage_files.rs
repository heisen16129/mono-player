//! Offline packager assembly of the existing file service; no application state or RPC.
#[path="../../../src-tauri/src/plugin_host/storage_files/local.rs"] pub(crate) mod local;
#[path="../../../src-tauri/src/plugin_host/storage_files/local_handles.rs"] mod local_handles;
#[path="../../../src-tauri/src/plugin_host/storage_files/staging.rs"] mod staging;
#[path="../../../src-tauri/src/plugin_host/storage_files/named.rs"] mod named;
#[path="../../../src-tauri/src/plugin_host/storage_files/task_files.rs"] mod task_files;
pub(crate) use task_files::TaskFiles;
pub(crate) use named::{write_named, write_unique};
