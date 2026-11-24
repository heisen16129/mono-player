use crate::{models::plugin_host::operations::OperationStatus,plugin_host::gateway::Binding};
#[derive(Clone)]
pub(crate) struct OperationKey {pub owner:Binding,pub module:String,pub id:String}
#[derive(Clone)]
pub(crate) struct OperationIssue {pub key:OperationKey,pub service:String,pub method:String,pub provider_revision:String}
pub(crate) struct OperationUpdate {pub key:OperationKey,pub status:OperationStatus}
