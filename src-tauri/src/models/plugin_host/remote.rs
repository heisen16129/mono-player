use super::Runtime;
use serde::Serialize;
#[derive(Clone,Copy,Debug,PartialEq,Eq,Serialize)]
#[serde(rename_all="kebab-case")]
pub(crate) enum ProviderRuntime{Rust,Node,HostJs}
impl ProviderRuntime{pub(crate) fn execute_permission(self)->Option<&'static str>{match self{Self::Node=>Some("runtime.node.execute"),Self::HostJs=>Some("runtime.host-js.execute"),_=>None}}pub(crate) fn module(self)->Runtime{match self{Self::Rust=>Runtime::Rust,Self::Node=>Runtime::Node,Self::HostJs=>Runtime::HostJs}}}
