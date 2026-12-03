use crate::plugin_host::downloads_remote::models::download_record::{DownloadDeleteTarget as DeleteTarget,DownloadRevealTarget as RevealTarget,DownloadClearTarget};
use super::{records,clear,control::{missing,changed},READ,WRITE_TABLES};
use crate::{models::{plugin_host::{Result,HostError,ErrorCode},sqlite_domain::{DomainId,Owner,OperationDeclaration,OperationMode,DomainOperation}},plugin_host::storage::{domain::{Domains},sqlite::{Adapter,Session,Control}}};
fn no_path()->HostError{HostError::new(ErrorCode::ServiceUnavailable,"下载文件路径不存在")}
fn check_delete_target(session:&Session<'_>,target:&DeleteTarget)->Result<()>{
    let(current,run)=records::get(session,&target.item.id)?.ok_or_else(missing)?;
    if current.generation!=target.item.generation || current.status!="downloaded" || run.is_some() || current.file_path!=target.item.file_path || current.lyrics_path!=target.item.lyrics_path{return Err(changed());}Ok(())
}
struct PrepareDelete;
impl DomainOperation for PrepareDelete{
    type Input=String;type Output=DeleteTarget;
    const DECLARATION:&'static OperationDeclaration=&OperationDeclaration{name:"downloads.prepareDelete",..READ};
    fn validate(_: &String)->Result<()>{Ok(())}
}
impl Adapter for PrepareDelete{
    fn execute(session:&Session<'_>,id:String)->Result<Self::Output>{
        let(item,run)=records::get(session,&id)?.ok_or_else(missing)?;
        if item.status!="downloaded" || run.is_some(){return Err(changed());}if item.file_path.is_none(){return Err(no_path());}Ok(DeleteTarget{item})
    }
}
struct CheckDelete;
impl DomainOperation for CheckDelete{
    type Input=DeleteTarget;type Output=();
    const DECLARATION:&'static OperationDeclaration=&OperationDeclaration{name:"downloads.checkDelete",..READ};
    fn validate(_: &Self::Input)->Result<()>{Ok(())}
}
impl Adapter for CheckDelete{fn execute(session:&Session<'_>,target:DeleteTarget)->Result<()>{check_delete_target(session,&target)}}
struct CommitDelete;
impl DomainOperation for CommitDelete{
    type Input=DeleteTarget;type Output=();
    const DECLARATION:&'static OperationDeclaration=&OperationDeclaration{name:"downloads.commitDelete",domains:&[DomainId::Downloads],reads:WRITE_TABLES,writes:WRITE_TABLES,mode:OperationMode::WriteTransaction};
    fn validate(_: &Self::Input)->Result<()>{Ok(())}
}
impl Adapter for CommitDelete{
    fn execute(session:&Session<'_>,target:DeleteTarget)->Result<()>{check_delete_target(session,&target)?;clear::remove(session,&DownloadClearTarget{id:target.item.id,generation:target.item.generation,run:None})}
}
struct PrepareReveal;
impl DomainOperation for PrepareReveal{
    type Input=String;type Output=RevealTarget;
    const DECLARATION:&'static OperationDeclaration=&OperationDeclaration{name:"downloads.prepareReveal",..READ};
    fn validate(_: &String)->Result<()>{Ok(())}
}
impl Adapter for PrepareReveal{
    fn execute(session:&Session<'_>,id:String)->Result<Self::Output>{
        let(item,_)=records::get(session,&id)?.ok_or_else(missing)?;if item.status!="downloaded"{return Err(changed());}
        let stored_path=item.file_path.filter(|path|!path.trim().is_empty()).ok_or_else(no_path)?;
        Ok(RevealTarget{id,generation:item.generation,path:std::path::PathBuf::from(&stored_path),stored_path})
    }
}
struct CheckReveal;
impl DomainOperation for CheckReveal{
    type Input=RevealTarget;type Output=();
    const DECLARATION:&'static OperationDeclaration=&OperationDeclaration{name:"downloads.checkReveal",..READ};
    fn validate(_: &Self::Input)->Result<()>{Ok(())}
}
impl Adapter for CheckReveal{
    fn execute(session:&Session<'_>,target:RevealTarget)->Result<()>{
        let current=records::identity(session,&target.id)?.ok_or_else(missing)?;
        if current.generation!=target.generation || current.status!="downloaded" || current.file_path.as_deref()!=Some(target.stored_path.as_str()){return Err(changed());}Ok(())
    }
}
pub(crate) fn prepare_delete(engine:&Domains,id:&str,control:&Control)->Result<DeleteTarget>{engine.run::<PrepareDelete>(Owner::Downloads,id.into(),control)}
pub(crate) fn check_delete(engine:&Domains,target:&DeleteTarget,control:&Control)->Result<()>{engine.run::<CheckDelete>(Owner::Downloads,target.clone(),control)}
pub(crate) fn commit_delete(engine:&Domains,target:&DeleteTarget,control:&Control)->Result<()>{engine.run::<CommitDelete>(Owner::Downloads,target.clone(),control)}
pub(crate) fn prepare_reveal(engine:&Domains,id:&str,control:&Control)->Result<RevealTarget>{engine.run::<PrepareReveal>(Owner::Downloads,id.into(),control)}
pub(crate) fn check_reveal(engine:&Domains,target:&RevealTarget,control:&Control)->Result<()>{engine.run::<CheckReveal>(Owner::Downloads,target.clone(),control)}








