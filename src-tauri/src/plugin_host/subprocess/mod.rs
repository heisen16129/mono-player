//! Managed subprocess service and its native lifecycle.
mod environment;
mod output;
mod spec;
pub(crate) mod restart;
mod registry;
mod executable;

pub(super) fn resolve_host_executable(command: &str) -> Option<std::path::PathBuf> {
    let environment = ["PATH", "PATHEXT"].into_iter()
        .filter_map(|key| std::env::var(key).ok().map(|value| (key.to_owned(), value)))
        .collect();
    executable::resolve(command, &environment).ok()
}
#[cfg(windows)]
mod windows;
#[cfg(any(target_os="linux",target_os="macos"))]
mod posix;
#[cfg(windows)]
use windows as native;
#[cfg(any(target_os="linux",target_os="macos"))]
use posix as native;

#[derive(Clone,Copy)]
struct Exit {code:Option<u32>,signal:Option<i32>}

#[cfg(any(windows,target_os="linux",target_os="macos"))]
mod process;
#[cfg(any(windows,target_os="linux",target_os="macos"))]
pub(crate) mod service;
#[cfg(any(windows,target_os="linux",target_os="macos"))]
pub(crate) mod worker;
#[cfg(any(windows,target_os="linux",target_os="macos"))]
mod cleanup;
#[cfg(any(windows,target_os="linux",target_os="macos"))]
pub(crate) mod remote;
