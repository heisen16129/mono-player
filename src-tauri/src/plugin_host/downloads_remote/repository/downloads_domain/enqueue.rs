use crate::plugin_host::downloads_remote::models::download_record::{DownloadRecord,DownloadEnqueueTarget,DownloadRetryTarget,PreparedDownload,DownloadAdmission};
use super::{records,control::{missing,changed},READ,WRITE_TABLES};
use crate::{models::{plugin_host::{Result,HostError},sqlite_domain::{DomainId,Owner,OperationDeclaration,OperationMode,DomainOperation}},plugin_host::downloads_remote::downloads::DownloadTrackRequest,plugin_host::storage::{domain::{Domains},sqlite::{Adapter,Session,Control}}};
fn source(request:&DownloadTrackRequest)->(String,String,String){
    let name=request.track.source_name.clone().unwrap_or_else(||"本地".into());let source=request.track.source_id.clone().unwrap_or_else(||request.track.id.to_string());let id=format!("{name}:{source}");(name,source,id)
}
struct Prepare;
impl DomainOperation for Prepare{
    type Input=DownloadTrackRequest;type Output=PreparedDownload;
    const DECLARATION:&'static OperationDeclaration=&OperationDeclaration{name:"downloads.prepareEnqueue",..READ};
    fn validate(request:&Self::Input)->Result<()>{
        if !std::path::Path::new(&request.download_dir).is_absolute() || request.download_dir.chars().any(char::is_control){return Err(HostError::invalid("请选择有效的绝对下载目录"));}
        let(_,_,id)=source(request);if id.len()>32768 || id.chars().any(char::is_control){return Err(HostError::invalid("下载来源身份无效"));}Ok(())
    }
}
impl Adapter for Prepare{
    fn execute(session:&Session<'_>,request:DownloadTrackRequest)->Result<PreparedDownload>{
        let(source_name,source_id,id)=source(&request);let current=records::identity(session,&id)?;
        if current.as_ref().is_some_and(|item|matches!(item.status.as_str(),"queued"|"resolving"|"downloading"|"paused"|"downloaded")){return Ok(PreparedDownload::Existing(id));}
        if current.as_ref().is_some_and(|item|item.run.is_some()){return Err(changed());}
        let expected=current.map(|item|(item.generation,item.status));let track=&request.track;
        let item=DownloadRecord{id,generation:None,title:track.title.clone(),artist:track.artist.clone(),album:track.album.clone(),duration:track.duration,source_name,source_id,artwork:track.artwork.clone(),status:"queued".into(),progress:0,
            created_at:std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap_or_default().as_millis()as i64,download_request:Some(request),file_path:None,lyrics_path:None,error:None};
        Ok(PreparedDownload::New(DownloadEnqueueTarget{item,expected}))
    }
}
struct Retry;
impl DomainOperation for Retry{
    type Input=String;type Output=DownloadRetryTarget;
    const DECLARATION:&'static OperationDeclaration=&OperationDeclaration{name:"downloads.prepareRetry",..READ};
    fn validate(_: &String)->Result<()>{Ok(())}
}
impl Adapter for Retry{
    fn execute(session:&Session<'_>,id:String)->Result<Self::Output>{
        let(item,run)=records::get(session,&id)?.ok_or_else(missing)?;if run.is_some() || !matches!(item.status.as_str(),"failed"|"paused"){return Err(changed());}
        if item.download_request.is_none(){return Err(HostError::invalid("缺少下载信息，请重新下载"));}Ok(DownloadRetryTarget{item})
    }
}
struct Admit;
impl DomainOperation for Admit{
    type Input=DownloadAdmission;type Output=();
    const DECLARATION:&'static OperationDeclaration=&OperationDeclaration{name:"downloads.admitAttempt",domains:&[DomainId::Downloads],reads:WRITE_TABLES,writes:WRITE_TABLES,mode:OperationMode::WriteTransaction};
    fn validate(_: &Self::Input)->Result<()>{Ok(())}
}
impl Adapter for Admit{
    fn execute(session:&Session<'_>,admission:DownloadAdmission)->Result<()>{
        match admission{
            DownloadAdmission::New{target,run}=>{
                let current=records::identity(session,&target.item.id)?.map(|item|(item.generation,item.status));if current!=target.expected{return Err(changed());}
                records::save(session,&target.item,Some(&run))
            },
            DownloadAdmission::Retry{target,run}=>{
                let current=records::identity(session,&target.item.id)?.ok_or_else(missing)?;
                if current.generation!=target.item.generation || current.run.is_some() || current.status!=target.item.status{return Err(changed());}
                let mut item=target.item;item.status="queued".into();item.progress=0;item.error=None;item.file_path=None;item.lyrics_path=None;records::save(session,&item,Some(&run))
            },
        }
    }
}
pub(crate) fn prepare_enqueue(engine:&Domains,request:DownloadTrackRequest,control:&Control)->Result<PreparedDownload>{engine.run::<Prepare>(Owner::Downloads,request,control)}
pub(crate) fn prepare_retry(engine:&Domains,id:&str,control:&Control)->Result<DownloadRetryTarget>{engine.run::<Retry>(Owner::Downloads,id.into(),control)}
pub(crate) fn admit(engine:&Domains,admission:DownloadAdmission,control:&Control)->Result<()>{engine.run::<Admit>(Owner::Downloads,admission,control)}









struct Ready;
impl DomainOperation for Ready {
    type Input=(DownloadRecord,String);type Output=();
    const DECLARATION:&'static OperationDeclaration=&OperationDeclaration{name:"downloads.ready",domains:&[DomainId::Downloads],reads:WRITE_TABLES,writes:WRITE_TABLES,mode:OperationMode::WriteTransaction};
    fn validate(_: &Self::Input)->Result<()>{Ok(())}
}
impl Adapter for Ready {
    fn execute(session:&Session<'_>,(mut item,run):Self::Input)->Result<()> {
        let current=records::identity(session,&item.id)?.ok_or_else(missing)?;
        if current.run.as_deref()!=Some(&run) || current.status!="resolving" {return Err(changed());}
        item.status="queued".into();item.progress=0;item.error=None;item.file_path=None;item.lyrics_path=None;
        records::save(session,&item,Some(&run))
    }
}
pub(crate) fn ready(engine:&Domains,item:DownloadRecord,run:&str,control:&Control)->Result<()>{engine.run::<Ready>(Owner::Downloads,(item,run.into()),control)}
