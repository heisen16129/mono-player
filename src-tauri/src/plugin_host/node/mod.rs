pub(crate) mod admission;
pub(crate) mod assets;
pub(crate) mod wire;
pub(crate) mod program;
pub(crate) mod process;
pub(crate) mod supervisor;
pub(crate) mod activation;
pub(crate) mod host_api;
pub(crate) use super::remote::{access,registry,calls as cancellation,delegation};




pub(crate) mod remote_client;
