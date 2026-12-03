use crate::plugin_host::downloads_remote::models::download_record::{DownloadRecord,DownloadRecordIdentity};
use crate::{models::{plugin_host::{Result,HostError,ErrorCode}},plugin_host::downloads_remote::downloads::DownloadQueueEvent,plugin_host::storage::sqlite::Session};
use rusqlite::params;
fn decode(payload:&str)->Result<DownloadRecord>{serde_json::from_str(payload).map_err(|_|HostError::new(ErrorCode::ServiceUnavailable,"Invalid stored download record"))}
pub(crate) fn identity(session:&Session<'_>,id:&str)->Result<Option<DownloadRecordIdentity>>{
    Ok(session.query("SELECT run_id,coalesce(json_extract(payload,'$.generation'),run_id),json_extract(payload,'$.status'),json_extract(payload,'$.filePath') FROM download_records WHERE id=?1",[id],|row|Ok(DownloadRecordIdentity{run:row.get(0)?,generation:row.get(1)?,status:row.get(2)?,file_path:row.get(3)?}))?.into_iter().next())
}
pub(crate) fn list(session:&Session<'_>,category:Option<&str>)->Result<Vec<DownloadRecord>>{
    let sql=match category{
        None=>"SELECT payload FROM download_records ORDER BY created_at DESC,rowid DESC",
        Some("downloaded")=>"SELECT payload FROM download_records WHERE json_extract(payload,'$.status')='downloaded' ORDER BY created_at DESC,rowid DESC",
        Some("downloading")=>"SELECT payload FROM download_records WHERE json_extract(payload,'$.status') IN('queued','resolving','downloading','paused','failed') ORDER BY created_at DESC,rowid DESC",
        _=>return Err(HostError::invalid("无效的下载分类")),
    };
    session.query(sql,[],|row|row.get::<_,String>(0))?.into_iter().map(|payload|decode(&payload)).collect()
}
pub(crate) fn get(session:&Session<'_>,id:&str)->Result<Option<(DownloadRecord,Option<String>)>>{
    let rows=session.query("SELECT payload,run_id FROM download_records WHERE id=?1",[id],|row|Ok((row.get::<_,String>(0)?,row.get::<_,Option<String>>(1)?)))?;
    rows.into_iter().next().map(|(payload,run)|{let mut item=decode(&payload)?;if item.generation.is_none(){item.generation=run.clone();}Ok((item,run))}).transpose()
}
pub(crate) fn save(session:&Session<'_>,item:&DownloadRecord,run:Option<&str>)->Result<()>{
    let mut item=item.clone();
    if let Some(run)=run{item.generation=Some(run.into());}else if item.generation.is_none(){item.generation=Some(get(session,&item.id)?.and_then(|(current,_)|current.generation).unwrap_or_else(||uuid::Uuid::new_v4().to_string()));}
    let payload=serde_json::to_string(&item).map_err(|_|HostError::invalid("Invalid download record"))?;
    session.execute("INSERT INTO download_records(id,run_id,created_at,payload) VALUES(?1,?2,?3,?4) ON CONFLICT(id) DO UPDATE SET run_id=excluded.run_id,created_at=excluded.created_at,payload=excluded.payload",params![item.id,run,item.created_at,payload])?;Ok(())
}
pub(crate) fn apply_event(session:&Session<'_>,event:&DownloadQueueEvent)->Result<Option<DownloadRecord>>{
    let id=session.query("SELECT id FROM download_records WHERE run_id=?1",[&event.task_id],|row|row.get::<_,String>(0))?.into_iter().next();
    let Some(id)=id else{return Ok(None)};let Some((mut item,run))=get(session,&id)?else{return Ok(None)};
    if item.status=="paused" && event.status=="downloading" || !matches!(item.status.as_str(),"queued"|"resolving"|"paused"|"downloading"){return Ok(None);}
    item.status=event.status.clone();item.progress=event.progress;item.error=event.error.clone();
    if event.status=="downloaded"{item.file_path=event.file_path.clone();item.lyrics_path=event.lyrics_path.clone();}
    let terminal=matches!(event.status.as_str(),"downloaded"|"failed");save(session,&item,if terminal{None}else{run.as_deref()})?;Ok(Some(item))
}
