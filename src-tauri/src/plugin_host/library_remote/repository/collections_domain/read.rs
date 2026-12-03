use crate::plugin_host::library_remote::repository::track_mapping::track_from_row;
use crate::plugin_host::library_remote::repository::{favorites::identity_key,library_queries};
use crate::plugin_host::library_remote::models::collections::Favorite;
use crate::plugin_host::library_remote::models::collections::UserPlaylist;
use crate::models::Track;
use crate::plugin_host::library_remote::models::collections::TrackStatistics;
use crate::models::plugin_host::Result;
use crate::models::plugin_host::HostError;
use crate::models::plugin_host::ErrorCode;
use crate::plugin_host::storage::sqlite::Session;
use std::collections::HashMap;

pub(crate) fn library(session:&Session<'_>)->Result<HashMap<String,Track>>{
    Ok(session.query(library_queries::ALL,[],track_from_row)?.into_iter().map(|track|(identity_key(&track),track)).collect())
}
pub(crate) fn favorites(session:&Session<'_>)->Result<Vec<Favorite>>{
    let library=library(session)?;
    session.query("SELECT id,identity_key,snapshot_json FROM favorites ORDER BY created_at DESC,id DESC",[],|row|Ok((row.get::<_,i64>(0)?,row.get::<_,String>(1)?,row.get::<_,String>(2)?)))?.into_iter().map(|(id,key,snapshot)|{
        let track=match library.get(&key){Some(track)=>track.clone(),None=>serde_json::from_str(&snapshot).map_err(|_|HostError::new(ErrorCode::ServiceUnavailable,"Invalid stored track snapshot"))?};
        Ok(Favorite{id,identity_key:key,track})
    }).collect()
}
pub(crate) fn playlists(session:&Session<'_>)->Result<Vec<UserPlaylist>>{
    let library=library(session)?;let mut items=HashMap::<String,Vec<Track>>::new();
    for(id,key,snapshot)in session.query("SELECT playlist_id,identity_key,snapshot_json FROM playlist_tracks ORDER BY position,id",[],|row|Ok((row.get::<_,String>(0)?,row.get::<_,String>(1)?,row.get::<_,String>(2)?)))?{
        let track=match library.get(&key){Some(track)=>track.clone(),None=>serde_json::from_str(&snapshot).map_err(|_|HostError::new(ErrorCode::ServiceUnavailable,"Invalid stored track snapshot"))?};
        items.entry(id).or_default().push(track);
    }
    session.query("SELECT id,name,cover,created_at FROM playlists ORDER BY created_at,rowid",[],|row|{
        let id:String=row.get(0)?;let tracks=items.remove(&id).unwrap_or_default();
        Ok(UserPlaylist{statistics:TrackStatistics::from_tracks(&tracks),id,name:row.get(1)?,cover:row.get(2)?,created_at:row.get(3)?,track_ids:tracks.iter().map(|track|track.id).collect(),tracks})
    })
}
