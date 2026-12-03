use crate::plugin_host::downloads_remote::models::download_record::DownloadClearTarget as Target;
use super::{records,control::{missing,changed},READ,WRITE_TABLES};
use crate::{models::{plugin_host::Result,sqlite_domain::{DomainId,Owner,OperationDeclaration,OperationMode,DomainOperation}},plugin_host::storage::{domain::{Domains},sqlite::{Adapter,Session,Control}}};
use rusqlite::params;
fn prepare(session:&Session<'_>,id:&str)->Result<Target>{
    let identity=records::identity(session,id)?.ok_or_else(missing)?;Ok(Target{id:id.into(),generation:identity.generation,run:identity.run})
}
struct Prepare;
impl DomainOperation for Prepare{
    type Input=String;type Output=Target;
    const DECLARATION:&'static OperationDeclaration=&OperationDeclaration{name:"downloads.prepareClear",..READ};
    fn validate(_: &String)->Result<()>{Ok(())}
}
impl Adapter for Prepare{fn execute(session:&Session<'_>,id:String)->Result<Target>{prepare(session,&id)}}
struct Current;
impl DomainOperation for Current{
    type Input=Target;type Output=Option<String>;
    const DECLARATION:&'static OperationDeclaration=&OperationDeclaration{name:"downloads.currentRunForClear",..READ};
    fn validate(_: &Target)->Result<()>{Ok(())}
}
impl Adapter for Current{
    fn execute(session:&Session<'_>,target:Target)->Result<Self::Output>{let current=prepare(session,&target.id)?;if current.generation!=target.generation{return Err(changed());}Ok(current.run)}
}
struct Commit;
impl DomainOperation for Commit{
    type Input=Target;type Output=();
    const DECLARATION:&'static OperationDeclaration=&OperationDeclaration{name:"downloads.commitClear",domains:&[DomainId::Downloads],reads:WRITE_TABLES,writes:WRITE_TABLES,mode:OperationMode::WriteTransaction};
    fn validate(_: &Target)->Result<()>{Ok(())}
}
impl Adapter for Commit{
    fn execute(session:&Session<'_>,target:Target)->Result<()>{
        remove(session,&target)
    }
}
pub(crate) fn remove(session:&Session<'_>,target:&Target)->Result<()>{
    if session.execute("DELETE FROM download_records WHERE id=?1 AND coalesce(json_extract(payload,'$.generation'),run_id) IS ?2",params![target.id,target.generation])?!=1{return Err(changed());}Ok(())
}
pub(crate) fn prepare_clear(engine:&Domains,id:&str,control:&Control)->Result<Target>{engine.run::<Prepare>(Owner::Downloads,id.into(),control)}
pub(crate) fn current_run(engine:&Domains,target:&Target,control:&Control)->Result<Option<String>>{engine.run::<Current>(Owner::Downloads,target.clone(),control)}
pub(crate) fn commit_clear(engine:&Domains,target:&Target,control:&Control)->Result<()>{engine.run::<Commit>(Owner::Downloads,target.clone(),control)}






