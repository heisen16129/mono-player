use crate::{models::{Track,plugin_host::{Result,HostError},sqlite_domain::CollectionMutation},plugin_host::storage::sqlite::Session,plugin_host::library_remote::repository::favorites::identity_key};
use rusqlite::params;
use super::read;

fn require(session:&Session<'_>,id:&str)->Result<()>{
    if session.one("SELECT EXISTS(SELECT 1 FROM playlists WHERE id=?1)",[id],|row|row.get::<_,bool>(0))?{Ok(())}else{Err(HostError::invalid("歌单不存在"))}
}
fn name(session:&Session<'_>,id:&str,name:&str)->Result<()>{
    if name.trim().is_empty(){return Err(HostError::invalid("歌单名称不能为空"));}
    if session.one("SELECT EXISTS(SELECT 1 FROM playlists WHERE name=?1 AND id<>?2)",params![name.trim(),id],|row|row.get::<_,bool>(0))?{return Err(HostError::invalid("已存在同名歌单"));}Ok(())
}
fn edit(session:&Session<'_>,id:&str,tracks:&[Track],add:bool)->Result<()>{
    require(session,id)?;let library=read::library(session)?;
    let first:i64=session.one("SELECT COALESCE(MIN(position),0) FROM playlist_tracks WHERE playlist_id=?1",[id],|row|row.get(0))?;
    for(index,track)in tracks.iter().enumerate(){
        if track.path.trim().is_empty(){return Err(HostError::invalid("歌曲路径不能为空"));}
        let key=identity_key(track);
        if add{
            let snapshot=serde_json::to_string(track).map_err(|_|HostError::invalid("Invalid track snapshot"))?;
            session.execute("INSERT INTO playlist_tracks(playlist_id,identity_key,local_track_id,snapshot_json,position) VALUES(?1,?2,?3,?4,?5) ON CONFLICT(playlist_id,identity_key) DO NOTHING",params![id,key,library.get(&key).map(|track|track.id),snapshot,first-tracks.len()as i64+index as i64])?;
        }else{session.execute("DELETE FROM playlist_tracks WHERE playlist_id=?1 AND identity_key=?2",params![id,key])?;}
    }
    session.execute("UPDATE playlists SET updated_at=?1 WHERE id=?2",params![chrono::Utc::now().timestamp_millis(),id])?;Ok(())
}
pub(crate) fn apply(session:&Session<'_>,input:CollectionMutation)->Result<()>{
    match input{
        CollectionMutation::AddFavorite{track}=>{
            if track.path.trim().is_empty(){return Err(HostError::invalid("歌曲路径不能为空"));}
            let key=identity_key(&track);let library=read::library(session)?;
            let snapshot=serde_json::to_string(&track).map_err(|_|HostError::invalid("Invalid track snapshot"))?;
            session.execute("INSERT INTO favorites(identity_key,local_track_id,source_provider_id,source_track_id,snapshot_json) VALUES(?1,?2,?3,?4,?5) ON CONFLICT(identity_key) DO NOTHING",params![key,library.get(&key).map(|track|track.id),track.source_provider_id,track.source_id,snapshot])?;
        },
        CollectionMutation::RemoveFavorite{id}=>{session.execute("DELETE FROM favorites WHERE id=?1",[id])?;},
        CollectionMutation::Create{name:label,cover,tracks}=>{
            let id=uuid::Uuid::new_v4().to_string();name(session,&id,&label)?;
            session.execute("INSERT INTO playlists(id,name,cover,created_at,updated_at) VALUES(?1,?2,?3,?4,?4)",params![id,label.trim(),cover.as_deref().map(str::trim).filter(|value|!value.is_empty()),chrono::Utc::now().timestamp_millis()])?;
            edit(session,&id,&tracks,true)?;
        },
        CollectionMutation::Rename{id,name:label}=>{require(session,&id)?;name(session,&id,&label)?;session.execute("UPDATE playlists SET name=?1,updated_at=?2 WHERE id=?3",params![label.trim(),chrono::Utc::now().timestamp_millis(),id])?;},
        CollectionMutation::Cover{id,cover}=>{require(session,&id)?;session.execute("UPDATE playlists SET cover=?1,updated_at=?2 WHERE id=?3",params![cover.as_deref().map(str::trim).filter(|value|!value.is_empty()),chrono::Utc::now().timestamp_millis(),id])?;},
        CollectionMutation::Delete{id}=>{session.execute("DELETE FROM playlists WHERE id=?1",[id])?;},
        CollectionMutation::Tracks{id,tracks,add}=>edit(session,&id,&tracks,add)?,
    }
    Ok(())
}
