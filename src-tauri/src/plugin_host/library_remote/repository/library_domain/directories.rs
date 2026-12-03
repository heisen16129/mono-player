use crate::plugin_host::library_remote::models::library_directories::{PreparedDirectories,DirectorySnapshot};
use crate::plugin_host::library_remote::repository::track_mapping::{normalized_track_path,normalized_music_dir};
use crate::plugin_host::library_remote::repository::favorites::identity_key;
use super::{ReadDirectories,ReadTracks,List};
use crate::models::Track;
use crate::plugin_host::library_remote::models::collections::TrackStatistics;
use crate::models::plugin_host::Result;
use crate::models::plugin_host::HostError;
use crate::models::plugin_host::ErrorCode;
use crate::models::sqlite_domain::DomainId as D;
use crate::models::sqlite_domain::TableId as T;
use crate::models::sqlite_domain::Owner;
use crate::models::sqlite_domain::OperationDeclaration;
use crate::models::sqlite_domain::OperationMode;
use crate::models::sqlite_domain::DomainOperation;
use crate::plugin_host::storage::domain::Domains;
use crate::plugin_host::storage::sqlite::Adapter;
use crate::plugin_host::storage::sqlite::Session;
use crate::plugin_host::storage::sqlite::Control;
use std::collections::{HashMap,HashSet};
use rusqlite::params;

struct Replace;
impl DomainOperation for Replace {
    type Input=PreparedDirectories;type Output=(DirectorySnapshot,Vec<String>);
    const DECLARATION:&'static OperationDeclaration=&OperationDeclaration{
        name:"library.replaceDirectories",domains:&[D::LibraryDirectories,D::Library,D::Favorites,D::Playlists],
        reads:&[T::LibraryDirectories,T::Tracks,T::Favorites,T::Playlists,T::PlaylistTracks],
        writes:&[T::LibraryDirectories,T::Tracks,T::Favorites,T::Playlists,T::PlaylistTracks],mode:OperationMode::WriteTransaction,
    };
    fn validate(_: &Self::Input)->Result<()>{Ok(())}
}
fn resolved(library:&HashMap<String,Track>,key:&str,snapshot:&str)->Result<Track>{
    match library.get(key){Some(track)=>Ok(track.clone()),None=>serde_json::from_str(snapshot).map_err(|_|HostError::invalid("Invalid stored track snapshot"))}
}
fn remove_directory(session:&Session<'_>,path:&str)->Result<Vec<String>>{
    let directory=normalized_music_dir(std::path::Path::new(path));let prefix=format!("{directory}/");
    let library=ReadTracks::execute(session,List::All)?.into_iter().map(|track|(identity_key(&track),track)).collect::<HashMap<_,_>>();
    let favorites=session.query("SELECT id,identity_key,snapshot_json FROM favorites ORDER BY created_at DESC,id DESC",[],|row|Ok((row.get::<_,i64>(0)?,row.get::<_,String>(1)?,row.get::<_,String>(2)?)))?;
    for(id,key,snapshot)in favorites {
        let track=resolved(&library,&key,&snapshot)?;
        if key.starts_with("[\"local\",") && normalized_track_path(&track.path).starts_with(&prefix){session.execute("DELETE FROM favorites WHERE id=?1",[id])?;}
    }
    session.execute("DELETE FROM favorites WHERE local_track_id IN(SELECT id FROM tracks WHERE music_dir=?1)",[&directory])?;
    let playlists=session.query("SELECT id FROM playlists",[],|row|row.get::<_,String>(0))?.into_iter().collect::<HashSet<_>>();
    let rows=session.query("SELECT playlist_id,identity_key,snapshot_json FROM playlist_tracks ORDER BY position,id",[],|row|Ok((row.get::<_,String>(0)?,row.get::<_,String>(1)?,row.get::<_,String>(2)?)))?;
    let mut changed=HashSet::new();
    for(id,key,snapshot)in rows {
        let track=resolved(&library,&key,&snapshot)?;let identity=identity_key(&track);
        if playlists.contains(&id) && identity.starts_with("[\"local\",") && normalized_track_path(&track.path).starts_with(&prefix){
            session.execute("DELETE FROM playlist_tracks WHERE playlist_id=?1 AND identity_key=?2",params![id,identity])?;changed.insert(id);
        }
    }
    for id in changed {session.execute("UPDATE playlists SET updated_at=?1 WHERE id=?2",params![chrono::Utc::now().timestamp_millis(),id])?;}
    session.execute("DELETE FROM playlist_tracks WHERE local_track_id IN(SELECT id FROM tracks WHERE music_dir=?1)",[&directory])?;
    let paths=session.query("SELECT path FROM tracks WHERE music_dir=?1",[&directory],|row|row.get(0))?;
    session.execute("DELETE FROM tracks WHERE music_dir=?1",[directory])?;Ok(paths)
}
impl Adapter for Replace {
    fn execute(session:&Session<'_>,input:PreparedDirectories)->Result<Self::Output>{
        if ReadDirectories::execute(session,())?!=input.expected{return Err(HostError::new(ErrorCode::Conflict,"Directory registration changed; refresh before retrying"));}
        let keys=input.next.iter().map(|path|normalized_track_path(path).trim_end_matches('/').to_owned()).collect::<HashSet<_>>();
        let mut removed=Vec::new();
        for path in input.previous.iter().filter(|path|!keys.contains(normalized_track_path(path).trim_end_matches('/'))){removed.extend(remove_directory(session,path)?);}
        let raw=serde_json::to_string(&input.next).map_err(|_|HostError::invalid("Invalid directory list"))?;
        session.execute("INSERT INTO library_directories(id,paths_json) VALUES(1,?1) ON CONFLICT(id) DO UPDATE SET paths_json=excluded.paths_json",[raw])?;
        let tracks=ReadTracks::execute(session,List::All)?;
        let snapshot=DirectorySnapshot{music_dir:input.next.first().cloned().unwrap_or_default(),music_dirs:input.next,statistics:TrackStatistics::from_tracks(&tracks),tracks,latest_added_tracks:ReadTracks::execute(session,List::Latest)?};
        Ok((snapshot,removed))
    }
}
pub(crate) fn replace_directories(engine:&Domains,input:PreparedDirectories,control:&Control)->Result<(DirectorySnapshot,Vec<String>)>{engine.run::<Replace>(Owner::Library,input,control)}


