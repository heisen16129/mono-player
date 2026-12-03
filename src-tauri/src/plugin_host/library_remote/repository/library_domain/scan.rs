use crate::{models::{plugin_host::{HostError,Result},sqlite_domain::{DomainId as D,TableId as T,Owner,OperationDeclaration,OperationMode,DomainOperation,ScanCommit}},plugin_host::storage::{domain::{Domains},sqlite::{Adapter,Session,Control}}};
use std::{path::Component,collections::HashSet};
use crate::plugin_host::library_remote::repository::track_mapping::{normalized_track_path,normalized_music_dir};
use rusqlite::params;

struct CommitScan;
impl DomainOperation for CommitScan {
    type Input=ScanCommit;type Output=Vec<String>;
    const DECLARATION:&'static OperationDeclaration=&OperationDeclaration{
        name:"library.commitScan",domains:&[D::Library,D::Favorites,D::Playlists],
        reads:&[T::Tracks,T::Favorites,T::PlaylistTracks],writes:&[T::Tracks,T::Favorites,T::PlaylistTracks],mode:OperationMode::WriteTransaction,
    };
    fn validate(input:&ScanCommit)->Result<()> {
        let prefix=format!("{}/",normalized_track_path(&input.root.to_string_lossy()).trim_end_matches('/'));
        if !input.root.is_absolute() || input.root.components().any(|part|matches!(part,Component::ParentDir)){return Err(HostError::invalid("Invalid scan directory"));}
        for track in &input.tracks {
            let path=std::path::Path::new(&track.path);
            if !path.is_absolute() || path.components().any(|part|matches!(part,Component::ParentDir)) || !normalized_track_path(&track.path).starts_with(&prefix){return Err(HostError::invalid("Scanned track is outside its directory"));}
        }
        Ok(())
    }
}
impl Adapter for CommitScan {
    fn execute(session:&Session<'_>,input:ScanCommit)->Result<Vec<String>> {
        let directory=normalized_music_dir(&input.root);
        let scanned=input.tracks.iter().map(|track|normalized_track_path(&track.path)).collect::<HashSet<_>>();
        for track in input.tracks {
            let paths=session.query("SELECT path FROM tracks",[],|row|row.get::<_,String>(0))?;
            let existing=paths.into_iter().find(|path|normalized_track_path(path)==normalized_track_path(&track.path));
            if let Some(path)=existing {
                session.execute("UPDATE tracks SET path=?1,title=?2,artist=?3,album=?4,duration=?5,artwork=?6,music_dir=?7,updated_at=CURRENT_TIMESTAMP WHERE path=?8",
                    params![track.path,track.title,track.artist,track.album,track.duration,track.artwork,directory,path])?;
            }else{
                let added_at=chrono::Utc::now().format("%Y-%m-%d %H:%M:%S").to_string();
                session.execute("INSERT INTO tracks(path,title,artist,album,duration,artwork,updated_at,added_at,scan_id,music_dir)
                    VALUES(?1,?2,?3,?4,?5,?6,CURRENT_TIMESTAMP,?7,?8,?9)
                    ON CONFLICT(path) DO UPDATE SET title=excluded.title,artist=excluded.artist,album=excluded.album,duration=excluded.duration,artwork=excluded.artwork,music_dir=COALESCE(excluded.music_dir,tracks.music_dir),updated_at=CURRENT_TIMESTAMP",
                    params![track.path,track.title,track.artist,track.album,track.duration,track.artwork,added_at,input.scan_id,directory])?;
            }
        }
        let paths=session.query("SELECT path FROM tracks WHERE music_dir=?1",[directory],|row|row.get::<_,String>(0))?;
        let mut removed=Vec::new();
        for path in paths {if !scanned.contains(&normalized_track_path(&path)){
            session.execute("DELETE FROM tracks WHERE path=?1",[&path])?;removed.push(path);
        }}
        Ok(removed)
    }
}
pub(crate) fn commit_scan(engine:&Domains,input:ScanCommit,control:&Control)->Result<Vec<String>>{engine.run::<CommitScan>(Owner::Library,input,control)}


