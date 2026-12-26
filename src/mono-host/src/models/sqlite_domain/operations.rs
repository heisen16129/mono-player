use crate::{models::plugin_host::operations::OperationStatus,identity::Binding};
#[derive(Clone)]
pub struct OperationKey {pub owner:Binding,pub module:String,pub id:String}
#[derive(Clone)]
pub struct OperationIssue {pub key:OperationKey,pub service:String,pub method:String,pub provider_revision:String}
pub struct OperationUpdate {pub key:OperationKey,pub status:OperationStatus}
