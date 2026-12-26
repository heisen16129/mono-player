use crate::models::plugin_host::{ErrorCode,HostError,Result};
use serde_json::Value;
#[derive(Default)]pub(super) struct State{snapshot:Option<Value>,revision:u64}
impl State{
 pub(super) fn read(&self)->Result<Value>{self.snapshot.clone().ok_or_else(||HostError::new(ErrorCode::ServiceUnavailable,"Theme appearance has not been published"))}
 pub(super) fn publish(&mut self,mut value:Value)->Value{
  self.revision+=1;value["revision"]=self.revision.into();self.snapshot=Some(value.clone());value
 }
}


















