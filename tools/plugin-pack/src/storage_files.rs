//! Offline packager assembly of the existing file service; no application state or RPC.
#[path="../../../src/mono-host/src/plugin_host/storage_files/local.rs"] pub(crate) mod local;
#[path="../../../src/mono-host/src/plugin_host/storage_files/local_handles.rs"] mod local_handles;
#[path="../../../src/mono-host/src/plugin_host/storage_files/staging.rs"] mod staging;
#[path="../../../src/mono-host/src/plugin_host/storage_files/named.rs"] mod named;
#[path="../../../src/mono-host/src/plugin_host/storage_files/task_files.rs"] mod task_files;
pub(crate) use task_files::TaskFiles;
pub(crate) use named::{write_named, write_unique};
