use crate::plugin_host::downloads_remote::models::download_record::DownloadRecord;
mod records;
pub(crate) mod playback;
mod control;
pub(crate) use control::{identity,prepare_control,check_control,commit_control,acknowledge_control};
mod clear;
pub(crate) use clear::{prepare_clear,current_run,commit_clear};
mod files;
pub(crate) use files::{prepare_delete,check_delete,commit_delete,prepare_reveal,check_reveal};
mod enqueue;
pub(crate) use enqueue::{prepare_enqueue,prepare_retry,admit,ready};
use crate::{models::{plugin_host::Result,sqlite_domain::{DomainId,TableId,Owner,OperationDeclaration,OperationMode,DomainOperation}},plugin_host::downloads_remote::downloads::DownloadQueueEvent,plugin_host::storage::{domain::{Domains},sqlite::{Adapter,Session,Control}}};
use serde_json::{Value,json};
const READ:OperationDeclaration=OperationDeclaration{name:"downloads.snapshot",domains:&[DomainId::Downloads],reads:&[TableId::DownloadRecords],writes:&[],mode:OperationMode::ReadOnly};
const WRITE_TABLES:&[TableId]=&[TableId::DownloadRecords];
struct Snapshot;
impl DomainOperation for Snapshot{
    type Input=();type Output=Value;const DECLARATION:&'static OperationDeclaration=&READ;
    fn validate(_: &())->Result<()>{Ok(())}
}
impl Adapter for Snapshot{
    fn execute(session:&Session<'_>,_:())->Result<Value>{
        let downloaded=records::list(session,Some("downloaded"))?;let downloading=records::list(session,Some("downloading"))?;
        let downloaded_keys:Vec<_>=downloaded.iter().map(|item|&item.id).collect();let pending_keys:Vec<_>=downloading.iter().filter(|item|matches!(item.status.as_str(),"queued"|"resolving"|"downloading"|"paused")).map(|item|&item.id).collect();
        Ok(json!({"downloaded":downloaded,"downloading":downloading,"downloadedKeys":downloaded_keys,"pendingKeys":pending_keys}))
    }
}
struct ApplyEvent;
impl DomainOperation for ApplyEvent{
    type Input=DownloadQueueEvent;type Output=Option<DownloadRecord>;
    const DECLARATION:&'static OperationDeclaration=&OperationDeclaration{name:"downloads.applyEvent",domains:&[DomainId::Downloads],reads:WRITE_TABLES,writes:WRITE_TABLES,mode:OperationMode::WriteTransaction};
    fn validate(_: &Self::Input)->Result<()>{Ok(())}
}
impl Adapter for ApplyEvent{fn execute(session:&Session<'_>,event:DownloadQueueEvent)->Result<Self::Output>{records::apply_event(session,&event)}}
struct Recover;
impl DomainOperation for Recover{
    type Input=();type Output=();
    const DECLARATION:&'static OperationDeclaration=&OperationDeclaration{name:"downloads.recoverInterruptedTasks",domains:&[DomainId::Downloads],reads:WRITE_TABLES,writes:WRITE_TABLES,mode:OperationMode::WriteTransaction};
    fn validate(_: &())->Result<()>{Ok(())}
}
impl Adapter for Recover{
    fn execute(session:&Session<'_>,_:())->Result<()>{
        for mut item in records::list(session,None)?{
            if matches!(item.status.as_str(),"queued"|"resolving"|"downloading"){item.status="failed".into();item.error=Some("下载已中断".into());}
            records::save(session,&item,None)?;
        }Ok(())
    }
}
struct WorkerStopped;
impl DomainOperation for WorkerStopped{
    type Input=();type Output=Vec<DownloadQueueEvent>;
    const DECLARATION:&'static OperationDeclaration=&OperationDeclaration{name:"downloads.workerStopped",domains:&[DomainId::Downloads],reads:WRITE_TABLES,writes:WRITE_TABLES,mode:OperationMode::WriteTransaction};
    fn validate(_: &())->Result<()>{Ok(())}
}
impl Adapter for WorkerStopped{
    fn execute(session:&Session<'_>,_:())->Result<Self::Output>{
        let mut events=Vec::new();for item in records::list(session,None)?{
            if let Some((_,Some(run)))=records::get(session,&item.id)?{
                let event=DownloadQueueEvent{task_id:run,status:"failed".into(),progress:item.progress,file_path:None,lyrics_path:None,error:Some("下载进程已退出，请重试".into())};
                if let Some(saved)=records::apply_event(session,&event)?{events.push(DownloadQueueEvent{task_id:saved.id,..event});}
            }
        }Ok(events)
    }
}
pub(crate) fn snapshot(engine:&Domains,control:&Control)->Result<Value>{engine.run::<Snapshot>(Owner::Downloads,(),control)}
pub(crate) fn apply_event(engine:&Domains,event:DownloadQueueEvent,control:&Control)->Result<Option<DownloadRecord>>{engine.run::<ApplyEvent>(Owner::Downloads,event,control)}
pub(crate) fn recover(engine:&Domains,control:&Control)->Result<()>{engine.run::<Recover>(Owner::Downloads,(),control)}
pub(crate) fn worker_stopped(engine:&Domains,control:&Control)->Result<Vec<DownloadQueueEvent>>{engine.run::<WorkerStopped>(Owner::Downloads,(),control)}





struct Statuses;
impl DomainOperation for Statuses {
    type Input = Vec<String>;
    type Output = std::collections::BTreeMap<String, String>;
    const DECLARATION: &'static OperationDeclaration = &READ;
    fn validate(keys: &Self::Input) -> Result<()> {
        if keys.len() > 200 { return Err(crate::models::plugin_host::HostError::invalid("Too many download keys")); }
        Ok(())
    }
}
impl Adapter for Statuses {
    fn execute(session: &Session<'_>, keys: Self::Input) -> Result<Self::Output> {
        Ok(session.query(
            "SELECT id,json_extract(payload,'$.status') FROM download_records WHERE id IN (SELECT value FROM json_each(?1))",
            [json!(keys).to_string()], |row| Ok((row.get(0)?, row.get(1)?)),
        )?.into_iter().collect())
    }
}
pub(crate) fn statuses(engine: &Domains, keys: Vec<String>, control: &Control) -> Result<Value> {
    Ok(json!(engine.run::<Statuses>(Owner::Downloads, keys, control)?))
}
