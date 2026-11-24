use serde::{Deserialize,Serialize};
#[derive(Debug,Clone,Copy,Serialize,PartialEq,Eq)]#[serde(rename_all="kebab-case")]
pub(crate) enum OperationState{Queued,Dispatched,Succeeded,Failed,Cancelled,Unknown,Rejected}
#[derive(Clone,Copy,Deserialize,Serialize)]#[serde(deny_unknown_fields)]
pub(crate) struct OperationProgress{pub completed:u32,pub total:u32}
#[derive(Clone,Serialize)]#[serde(rename_all="camelCase")]
pub(crate) struct OperationStatus{
 pub operation_id:String,pub state:OperationState,pub cancel_requested:bool,pub finished:bool,
 #[serde(skip_serializing_if="Option::is_none")]pub progress:Option<OperationProgress>,
}

#[derive(Serialize)]#[serde(rename_all="camelCase")]
pub(crate) struct DurableOperation{
    #[serde(flatten)]pub status:OperationStatus,
    pub service_id:String,pub method:String,pub provider_revision:String,pub created_at:i64,pub updated_at:i64,
    #[serde(skip)]pub(crate) instance_id:String,
}
#[derive(Serialize)]#[serde(rename_all="camelCase")]
pub(crate) struct OperationHistoryPage{pub operations:Vec<DurableOperation>,pub next_cursor:Option<String>}

impl DurableOperation{pub(crate) fn recover(&mut self,live:bool){if !live && self.status.state==OperationState::Dispatched{self.status.state=OperationState::Unknown;}}}
