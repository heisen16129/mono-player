use crate::{models::plugin_host::Request,plugin_host::gateway::Binding};
#[derive(Clone)]pub(crate) enum RecordRuntime{Browser,HostJs}
pub(crate) struct RecordOperation{pub binding:Binding,pub request:Request,pub runtime:RecordRuntime}
