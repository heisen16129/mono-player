//! Compiled Node runtime provider; business modules remain separate plugins.
pub(crate) mod admission;
pub(crate) mod service;
pub(crate) mod lifecycle;
mod managed;
#[cfg(test)] mod tests;
fn unavailable()->crate::models::plugin_host::HostError{crate::models::plugin_host::HostError::new(crate::models::plugin_host::ErrorCode::ServiceUnavailable,"Node runtime plugin is unavailable")}
pub(crate) mod automatic;
pub(crate) mod assets;
pub(crate) mod wire;
pub(crate) mod program;
pub(crate) mod process;
pub(crate) mod supervisor;
pub(crate) mod activation;
pub(crate) mod host_api;
pub(crate) use super::remote::{access,registry,calls as cancellation,delegation};
pub(crate) mod remote_client;

pub(crate) mod background;

