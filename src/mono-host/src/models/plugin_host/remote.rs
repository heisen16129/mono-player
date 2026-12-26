use super::Runtime;
use serde::Serialize;
#[derive(Clone,Copy,Debug,PartialEq,Eq,Serialize)]
#[serde(rename_all="kebab-case")]
pub enum ProviderRuntime{Rust,HostJs}
impl ProviderRuntime{pub fn execute_permission(self)->Option<&'static str>{match self{Self::HostJs=>Some("runtime.host-js.execute"),_=>None}}pub fn module(self)->Runtime{match self{Self::Rust=>Runtime::Rust,Self::HostJs=>Runtime::HostJs}}}
