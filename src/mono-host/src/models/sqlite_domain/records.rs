use crate::{models::plugin_host::Request,identity::Binding};
#[derive(Clone)]pub enum RecordRuntime{Browser,HostJs}
pub struct RecordOperation{pub binding:Binding,pub request:Request,pub runtime:RecordRuntime}
