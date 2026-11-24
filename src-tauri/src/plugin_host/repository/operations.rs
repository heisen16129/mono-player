use crate::{models::plugin_host::{ErrorCode,HostError,Result,operations::{OperationStatus,DurableOperation as Receipt,OperationHistoryPage as Page}},plugin_host::gateway::Binding};
use rusqlite::Connection;

use std::sync::Arc;
use crate::{models::sqlite_domain::{OperationKey,OperationIssue,OperationUpdate},plugin_host::{storage::{domain::{Domains,WeakDomains},sqlite::{Control},domain::operations as domain},requests::Deadline}};

pub(crate) fn initialize(db:&Connection)->Result<()> {
    let transaction=db.unchecked_transaction().map_err(|_|unavailable())?;
    transaction.execute_batch("CREATE TABLE IF NOT EXISTS plugin_host_operation_meta(version INTEGER NOT NULL);
        INSERT INTO plugin_host_operation_meta SELECT 1 WHERE NOT EXISTS(SELECT 1 FROM plugin_host_operation_meta);
        CREATE TABLE IF NOT EXISTS plugin_host_operations(
            sequence INTEGER PRIMARY KEY AUTOINCREMENT,plugin_id TEXT NOT NULL,revision TEXT NOT NULL,module TEXT NOT NULL,
            operation_id TEXT NOT NULL,instance_id TEXT NOT NULL,service_id TEXT NOT NULL,method TEXT NOT NULL,provider_revision TEXT NOT NULL,
            phase TEXT NOT NULL,cancel_requested INTEGER NOT NULL,finished INTEGER NOT NULL,completed INTEGER,total INTEGER,
            created_at INTEGER NOT NULL,updated_at INTEGER NOT NULL,UNIQUE(plugin_id,revision,module,operation_id));").map_err(|_|unavailable())?;
    if transaction.query_row("SELECT version FROM plugin_host_operation_meta",[],|row|row.get::<_,i64>(0)).map_err(|_|unavailable())?!=1{
        return Err(HostError::new(ErrorCode::Unsupported,"Unsupported operation history schema"));
    }
    transaction.commit().map_err(|_|unavailable())
}
fn unavailable()->HostError{HostError::new(ErrorCode::ServiceUnavailable,"Durable operation history is unavailable")}
pub(crate) struct Journal{storage:WeakDomains}
#[derive(Clone)]pub(crate) struct Writer{journal:Arc<Journal>,input:OperationIssue}
impl Journal{
    pub(crate) fn new(storage:&Domains)->Self{Self{storage:storage.downgrade()}}
    fn engine(&self)->Result<Domains>{self.storage.upgrade().ok_or_else(unavailable)}
    fn control()->Control{Control::new(Deadline::after(std::time::Duration::from_secs(1)))}
    fn key(owner:&Binding,module:&str,id:&str)->OperationKey{OperationKey{owner:owner.clone(),module:module.into(),id:id.into()}}
    pub(crate) fn writer(self:&Arc<Self>,owner:&Binding,module:&str,id:&str,service:&str,method:&str,provider_revision:&str)->Result<Writer>{
        if !uuid::Uuid::parse_str(id).is_ok_and(|value|value.hyphenated().to_string()==id){return Err(HostError::invalid("Invalid durable operation identifier"));}
        Ok(Writer{journal:Arc::clone(self),input:OperationIssue{key:Self::key(owner,module,id),service:service.into(),method:method.into(),provider_revision:provider_revision.into()}})
    }
    pub(crate) fn unrecorded(&self,owner:&Binding,module:&str,id:&str)->Result<()>{domain::unrecorded(&self.engine()?,Self::key(owner,module,id),&Self::control())}
    pub(crate) fn read(&self,owner:&Binding,module:&str,id:&str,live:bool)->Result<Receipt>{domain::read(&self.engine()?,Self::key(owner,module,id),live,&Self::control())}
    pub(crate) fn list(&self,owner:&Binding,module:&str,before:Option<&str>,live:&[String])->Result<Page>{domain::list(&self.engine()?,Self::key(owner,module,""),before.map(str::to_string),live.to_vec(),&Self::control())}
}
impl Writer{
    pub(crate) fn issue(&self)->Result<()>{domain::issue(&self.journal.engine()?,self.input.clone(),&Journal::control())}
    // An accepted effect must retain its outcome even after the caller loses grants.
    pub(crate) fn update(&self,status:&OperationStatus)->Result<()>{domain::update(&self.journal.engine()?,OperationUpdate{key:self.input.key.clone(),status:status.clone()},&Journal::control())}
}


