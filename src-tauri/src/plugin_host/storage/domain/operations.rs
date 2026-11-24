//! Durable history SQL runs only in compiled, host-owned domain operations.
use crate::{models::{plugin_host::{ErrorCode,HostError,Result,DesiredState,Runtime,operations::{OperationProgress,OperationState,OperationStatus,DurableOperation as Receipt,OperationHistoryPage as Page}},sqlite_domain::{DomainOperation,OperationDeclaration,OperationMode,DomainId,TableId,Owner,OperationKey,OperationIssue,OperationUpdate}},plugin_host::storage::{domain::{Domains},sqlite::{Adapter,Session,Control}}};
use rusqlite::params;
use std::time::{SystemTime,UNIX_EPOCH};
fn unavailable()->HostError{HostError::new(ErrorCode::ServiceUnavailable,"Durable operation history is unavailable")}
fn now()->Result<i64>{SystemTime::now().duration_since(UNIX_EPOCH).ok().and_then(|value|i64::try_from(value.as_millis()).ok()).ok_or_else(unavailable)}
struct Unrecorded;
impl DomainOperation for Unrecorded{type Input=OperationKey;type Output=();
const DECLARATION:&'static OperationDeclaration=&OperationDeclaration{name:"operations.unrecorded",domains:&[DomainId::OperationHistory],reads:&[TableId::Operations],writes:&[],mode:OperationMode::ReadOnly};
fn validate(_: &Self::Input)->Result<()>{Ok(())}}
impl Adapter for Unrecorded{fn execute(db:&Session<'_>,input:Self::Input)->Result<Self::Output>{let OperationKey{owner,module,id}=input;
let exists:bool=db.one("SELECT EXISTS(SELECT 1 FROM plugin_host_operations WHERE plugin_id=?1 AND module=?2 AND operation_id=?3)",params![owner.plugin_id,module,id],|row|row.get(0))?;
if exists{return Err(HostError::new(ErrorCode::Conflict,"Operation identifier is already durably recorded"));}Ok(())}}
struct Read;
impl DomainOperation for Read{type Input=(OperationKey,bool);type Output=Receipt;
const DECLARATION:&'static OperationDeclaration=&OperationDeclaration{name:"operations.read",domains:&[DomainId::OperationHistory],reads:&[TableId::Operations],writes:&[],mode:OperationMode::ReadOnly};
fn validate(_: &Self::Input)->Result<()>{Ok(())}}
impl Adapter for Read{fn execute(db:&Session<'_>,input:Self::Input)->Result<Self::Output>{let (OperationKey{owner,module,id},live)=input;
let mut value=db.query("SELECT sequence,operation_id,phase,cancel_requested,finished,completed,total,service_id,method,provider_revision,created_at,updated_at,instance_id FROM plugin_host_operations WHERE plugin_id=?1 AND revision=?2 AND module=?3 AND operation_id=?4",params![owner.plugin_id,owner.revision,module,id],row)?.pop().ok_or_else(||HostError::new(ErrorCode::NotFound,"Operation is not recorded for this caller"))?;
value.recover(live && value.instance_id==owner.instance_id);Ok(value)}}
struct List;
impl DomainOperation for List{type Input=(OperationKey,Option<String>,Vec<String>);type Output=Page;
const DECLARATION:&'static OperationDeclaration=&OperationDeclaration{name:"operations.list",domains:&[DomainId::OperationHistory],reads:&[TableId::Operations],writes:&[],mode:OperationMode::ReadOnly};
fn validate(_: &Self::Input)->Result<()>{Ok(())}}
impl Adapter for List{fn execute(db:&Session<'_>,input:Self::Input)->Result<Self::Output>{let (OperationKey{owner,module,..},before,live)=input;
let before=if let Some(id)=before{db.query("SELECT sequence FROM plugin_host_operations WHERE plugin_id=?1 AND revision=?2 AND module=?3 AND operation_id=?4",params![owner.plugin_id,owner.revision,module,id],|row|row.get::<_,i64>(0))?.pop().ok_or_else(||HostError::invalid("Invalid operation history cursor"))?}else{i64::MAX};
let mut values=db.query("SELECT sequence,operation_id,phase,cancel_requested,finished,completed,total,service_id,method,provider_revision,created_at,updated_at,instance_id FROM plugin_host_operations WHERE plugin_id=?1 AND revision=?2 AND module=?3 AND sequence<?4 ORDER BY sequence DESC LIMIT 33",params![owner.plugin_id,owner.revision,module,before],row)?;
let more=values.len()>32;if more{values.pop();}let next_cursor=if more{values.last().map(|value|value.status.operation_id.clone())}else{None};
for value in &mut values{value.recover(live.contains(&value.status.operation_id) && value.instance_id==owner.instance_id);}Ok(Page{operations:values,next_cursor})}}
struct Issue;
impl DomainOperation for Issue{type Input=OperationIssue;type Output=();
const DECLARATION:&'static OperationDeclaration=&OperationDeclaration{name:"operations.issue",domains:&[DomainId::OperationHistory,DomainId::PluginCatalog],reads:&[TableId::Operations,TableId::Packages],writes:&[TableId::Operations],mode:OperationMode::WriteTransaction};
fn validate(_: &Self::Input)->Result<()>{Ok(())}}
impl Adapter for Issue{fn execute(db:&Session<'_>,input:Self::Input)->Result<Self::Output>{let OperationIssue{key:OperationKey{owner,module,id},service,method,provider_revision}=input;
let package=super::packages::get(db,&owner.plugin_id)?.ok_or_else(unavailable)?;
if package.revision!=owner.revision || package.desired!=DesiredState::Enabled || package.data_version!=package.manifest.data_version
|| !package.manifest.permissions.iter().any(|grant|grant=="tasks.write") || !package.grants.iter().any(|grant|grant=="tasks.write")
|| !package.manifest.modules.iter().any(|item|item.id==module && item.runtime==Runtime::IsolatedWeb){return Err(HostError::new(ErrorCode::PermissionDenied,"Operation history access is not authorized"));}
let time=now()?;
            let changed=db.execute("INSERT INTO plugin_host_operations(plugin_id,revision,module,operation_id,instance_id,service_id,method,provider_revision,phase,cancel_requested,finished,created_at,updated_at)
                SELECT ?1,?2,?3,?4,?5,?6,?7,?8,'dispatched',0,0,?9,?9 WHERE (SELECT COUNT(*) FROM plugin_host_operations)<4096 AND (SELECT COUNT(*) FROM plugin_host_operations WHERE plugin_id=?1)<256
                AND NOT EXISTS(SELECT 1 FROM plugin_host_operations WHERE plugin_id=?1 AND module=?3 AND operation_id=?4)",
                params![owner.plugin_id,owner.revision,module,id,owner.instance_id,service,method,provider_revision,time])?;
            if changed!=1{return Err(HostError::new(ErrorCode::Conflict,"Operation identifier is recorded or durable history capacity is exhausted"));}
Ok(())}}
struct Update;
impl DomainOperation for Update{type Input=OperationUpdate;type Output=();
const DECLARATION:&'static OperationDeclaration=&OperationDeclaration{name:"operations.update",domains:&[DomainId::OperationHistory],reads:&[TableId::Operations],writes:&[TableId::Operations],mode:OperationMode::WriteTransaction};
fn validate(_: &Self::Input)->Result<()>{Ok(())}}
impl Adapter for Update{fn execute(db:&Session<'_>,input:Self::Input)->Result<Self::Output>{let OperationUpdate{key:OperationKey{owner,module,id},status}=input;
let phase=serde_json::to_value(status.state).map_err(|_|unavailable())?;
            let changed=db.execute("UPDATE plugin_host_operations SET phase=?1,cancel_requested=?2,finished=?3,completed=?4,total=?5,updated_at=MAX(updated_at,?6) WHERE plugin_id=?7 AND revision=?8 AND module=?9 AND operation_id=?10 AND instance_id=?11",
                params![phase.as_str(),status.cancel_requested,status.finished,status.progress.map(|value|value.completed),status.progress.map(|value|value.total),now()?,owner.plugin_id,owner.revision,module,id,owner.instance_id])?;
            if changed!=1{return Err(unavailable());}Ok(())
}}
fn row(row:&rusqlite::Row<'_>)->rusqlite::Result<Receipt>{
    let phase:String=row.get(2)?;
    let state=match phase.as_str(){"dispatched"=>OperationState::Dispatched,"succeeded"=>OperationState::Succeeded,"failed"=>OperationState::Failed,"unknown"=>OperationState::Unknown,"cancelled"=>OperationState::Cancelled,"rejected"=>OperationState::Rejected,_=>return Err(rusqlite::Error::InvalidQuery)};
    let progress=match (row.get::<_,Option<u32>>(5)?,row.get::<_,Option<u32>>(6)?){(Some(completed),Some(total)) if total>0 && total<=1_000_000 && completed<=total=>Some(OperationProgress{completed,total}),(None,None)=>None,_=>return Err(rusqlite::Error::InvalidQuery)};
    Ok(Receipt{status:OperationStatus{operation_id:row.get(1)?,state,cancel_requested:row.get(3)?,finished:row.get(4)?,progress},service_id:row.get(7)?,method:row.get(8)?,provider_revision:row.get(9)?,created_at:row.get(10)?,updated_at:row.get(11)?,instance_id:row.get(12)?})
}
pub(crate) fn unrecorded(engine:&Domains,key:OperationKey,control:&Control)->Result<()>{engine.run_immediate::<Unrecorded>(Owner::Host,key,control)}
pub(crate) fn read(engine:&Domains,key:OperationKey,live:bool,control:&Control)->Result<Receipt>{engine.run_immediate::<Read>(Owner::Host,(key,live),control)}
pub(crate) fn list(engine:&Domains,key:OperationKey,before:Option<String>,live:Vec<String>,control:&Control)->Result<Page>{engine.run_immediate::<List>(Owner::Host,(key,before,live),control)}
pub(crate) fn issue(engine:&Domains,input:OperationIssue,control:&Control)->Result<()>{engine.run_immediate::<Issue>(Owner::Host,input,control)}
pub(crate) fn update(engine:&Domains,input:OperationUpdate,control:&Control)->Result<()>{engine.run_immediate::<Update>(Owner::Host,input,control)}
