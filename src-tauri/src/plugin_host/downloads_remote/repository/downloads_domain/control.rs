use crate::plugin_host::downloads_remote::models::download_record::{DownloadRecord,DownloadRecordIdentity,DownloadControlTarget as Target,DownloadControlAction as Action};
use super::{records,READ,WRITE_TABLES};
use crate::{models::{plugin_host::{Result,HostError,ErrorCode},sqlite_domain::{DomainId,Owner,OperationDeclaration,OperationMode,DomainOperation}},plugin_host::storage::{domain::{Domains},sqlite::{Adapter,Session,Control}},plugin_host::downloads_remote::download_records::control::{CHANGED,MISSING}};
use rusqlite::params;
pub(crate) fn missing()->HostError{HostError::new(ErrorCode::NotFound,MISSING)}
pub(crate) fn changed()->HostError{HostError::new(ErrorCode::Conflict,CHANGED)}
fn prepare(session:&Session<'_>,id:&str,action:Action)->Result<Target>{
    let identity=records::identity(session,id)?.ok_or_else(missing)?;
    let run=identity.run.filter(|_|identity.status==action.states().0).ok_or_else(changed)?;
    Ok(Target{id:id.into(),run})
}
fn check(session:&Session<'_>,target:&Target,action:Action)->Result<()>{
    if prepare(session,&target.id,action)?.run!=target.run{return Err(changed());}Ok(())
}
fn commit(session:&Session<'_>,target:&Target,action:Action)->Result<DownloadRecord>{
    let(expected,status)=action.states();
    let count=session.execute("UPDATE download_records SET payload=json_set(payload,'$.status',?4) WHERE id=?1 AND run_id=?2 AND json_extract(payload,'$.status')=?3",params![target.id,target.run,expected,status])?;
    let(item,run)=records::get(session,&target.id)?.ok_or_else(missing)?;
    if count==0 && (run.as_deref()!=Some(&target.run)||item.status!=status){return Err(changed());}Ok(item)
}
struct Identity;
impl DomainOperation for Identity{
    type Input=String;type Output=Option<DownloadRecordIdentity>;
    const DECLARATION:&'static OperationDeclaration=&OperationDeclaration{name:"downloads.identity",..READ};
    fn validate(_: &String)->Result<()>{Ok(())}
}
impl Adapter for Identity{fn execute(session:&Session<'_>,id:String)->Result<Self::Output>{records::identity(session,&id)}}
struct Prepare;
impl DomainOperation for Prepare{
    type Input=(String,Action);type Output=Target;
    const DECLARATION:&'static OperationDeclaration=&OperationDeclaration{name:"downloads.prepareControl",..READ};
    fn validate(_: &Self::Input)->Result<()>{Ok(())}
}
impl Adapter for Prepare{fn execute(session:&Session<'_>,(id,action):Self::Input)->Result<Target>{prepare(session,&id,action)}}
struct Check;
impl DomainOperation for Check{
    type Input=(Target,Action);type Output=();
    const DECLARATION:&'static OperationDeclaration=&OperationDeclaration{name:"downloads.checkControl",..READ};
    fn validate(_: &Self::Input)->Result<()>{Ok(())}
}
impl Adapter for Check{fn execute(session:&Session<'_>,(target,action):Self::Input)->Result<()>{check(session,&target,action)}}
struct Commit;
impl DomainOperation for Commit{
    type Input=(Target,Action);type Output=DownloadRecord;
    const DECLARATION:&'static OperationDeclaration=&OperationDeclaration{name:"downloads.commitPendingControl",domains:&[DomainId::Downloads],reads:WRITE_TABLES,writes:WRITE_TABLES,mode:OperationMode::WriteTransaction};
    fn validate(_: &Self::Input)->Result<()>{Ok(())}
}
impl Adapter for Commit{fn execute(session:&Session<'_>,(target,action):Self::Input)->Result<Self::Output>{check(session,&target,action)?;commit(session,&target,action)}}
struct Acknowledge;
impl DomainOperation for Acknowledge{
    type Input=(String,Action);type Output=Option<DownloadRecord>;
    const DECLARATION:&'static OperationDeclaration=&OperationDeclaration{name:"downloads.acknowledgeControl",domains:&[DomainId::Downloads],reads:WRITE_TABLES,writes:WRITE_TABLES,mode:OperationMode::WriteTransaction};
    fn validate(_: &Self::Input)->Result<()>{Ok(())}
}
impl Adapter for Acknowledge{
    fn execute(session:&Session<'_>,(run,action):Self::Input)->Result<Self::Output>{
        let id=session.query("SELECT id FROM download_records WHERE run_id=?1",[&run],|row|row.get::<_,String>(0))?.into_iter().next();
        id.map(|id|commit(session,&Target{id,run},action)).transpose()
    }
}
pub(crate) fn identity(engine:&Domains,id:&str,control:&Control)->Result<Option<DownloadRecordIdentity>>{engine.run::<Identity>(Owner::Downloads,id.into(),control)}
pub(crate) fn prepare_control(engine:&Domains,id:&str,action:Action,control:&Control)->Result<Target>{engine.run::<Prepare>(Owner::Downloads,(id.into(),action),control)}
pub(crate) fn check_control(engine:&Domains,target:&Target,action:Action,control:&Control)->Result<()>{engine.run::<Check>(Owner::Downloads,(target.clone(),action),control)}
pub(crate) fn commit_control(engine:&Domains,target:&Target,action:Action,control:&Control)->Result<DownloadRecord>{engine.run::<Commit>(Owner::Downloads,(target.clone(),action),control)}
pub(crate) fn acknowledge_control(engine:&Domains,run:&str,action:Action,control:&Control)->Result<Option<DownloadRecord>>{engine.run::<Acknowledge>(Owner::Downloads,(run.into(),action),control)}









