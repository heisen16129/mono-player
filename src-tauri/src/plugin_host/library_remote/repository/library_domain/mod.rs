//! Compiled library operations; callers choose a business operation, never SQL or tables.
use crate::{models::{Track,plugin_host::Result,sqlite_domain::{DomainId,TableId,Owner,OperationDeclaration,OperationMode,DomainOperation}},plugin_host::storage::{domain::{Domains},sqlite::{Adapter,Session,Control}}};
use crate::models::sqlite_domain::{TrackIdentity,TrackChange};
mod scan;
pub(crate) use scan::{commit_scan};
mod directories;
pub(crate) mod delete_track;
pub(crate) use directories::replace_directories;
mod queries;
pub(crate) use queries::{folder_summaries,group_tracks,overview,search,statistics,GroupQuery};

pub(crate) enum List { All,Latest,Recent }
struct ReadTracks;
impl DomainOperation for ReadTracks {
    type Input=List;type Output=Vec<Track>;
    const DECLARATION:&'static OperationDeclaration=&OperationDeclaration{
        name:"library.readTracks",domains:&[DomainId::Library],reads:&[TableId::Tracks],writes:&[],mode:OperationMode::ReadOnly,
    };
    fn validate(_: &Self::Input)->Result<()>{Ok(())}
}
impl Adapter for ReadTracks {
    fn execute(session:&Session<'_>,list:List)->Result<Vec<Track>> {
        let sql=match list {List::All=>crate::plugin_host::library_remote::repository::library_queries::ALL,List::Latest=>crate::plugin_host::library_remote::repository::library_queries::LATEST,List::Recent=>crate::plugin_host::library_remote::repository::library_queries::RECENT};
        session.query(sql,[],crate::plugin_host::library_remote::repository::track_mapping::track_from_row)
    }
}
pub(crate) fn read(engine:&Domains,list:List,control:&Control)->Result<Vec<Track>> {
    engine.run::<ReadTracks>(Owner::Library,list,control)
}
struct ReadDirectories;
impl DomainOperation for ReadDirectories {
    type Input=();type Output=Option<Vec<String>>;
    const DECLARATION:&'static OperationDeclaration=&OperationDeclaration{
        name:"library.readDirectories",domains:&[DomainId::LibraryDirectories],reads:&[TableId::LibraryDirectories],writes:&[],mode:OperationMode::ReadOnly,
    };
    fn validate(_: &())->Result<()>{Ok(())}
}
impl Adapter for ReadDirectories {
    fn execute(session:&Session<'_>,_:())->Result<Self::Output>{
        let rows=session.query("SELECT paths_json FROM library_directories WHERE id=1",[],|row|row.get::<_,String>(0))?;
        rows.first().map(|value|serde_json::from_str(value).map_err(|_|crate::models::plugin_host::HostError::invalid("Invalid stored library directories"))).transpose()
    }
}
pub(crate) fn directories(engine:&Domains,control:&Control)->Result<Option<Vec<String>>> {
    engine.run::<ReadDirectories>(Owner::Library,(),control)
}
struct MatchTrack;
impl DomainOperation for MatchTrack {
    type Input=TrackIdentity;type Output=bool;
    const DECLARATION:&'static OperationDeclaration=&OperationDeclaration{
        name:"library.matchTrack",domains:&[DomainId::Library],reads:&[TableId::Tracks],writes:&[],mode:OperationMode::ReadOnly,
    };
    fn validate(_: &Self::Input)->Result<()>{Ok(())}
}
impl Adapter for MatchTrack {
    fn execute(session:&Session<'_>,identity:TrackIdentity)->Result<bool>{
        let stored:Option<String>=session.optional("SELECT path FROM tracks WHERE id=?1",[identity.id],|row|row.get(0))?;
        Ok(stored.is_some_and(|path|super::track_mapping::normalized_track_path(&path)==super::track_mapping::normalized_track_path(&identity.path)))
    }
}
pub(crate) fn matches_track(engine:&Domains,identity:TrackIdentity,control:&Control)->Result<bool>{engine.run::<MatchTrack>(Owner::Library,identity,control)}
struct ContainsLocalPath;
impl DomainOperation for ContainsLocalPath {
    type Input=String; type Output=bool;
    const DECLARATION:&'static OperationDeclaration=&OperationDeclaration{name:"library.containsLocalPath",domains:&[DomainId::Library],reads:&[TableId::Tracks],writes:&[],mode:OperationMode::ReadOnly};
    fn validate(_: &String)->Result<()>{Ok(())}
}
impl Adapter for ContainsLocalPath {
    fn execute(session:&Session<'_>,path:String)->Result<bool>{
        // This is an exact indexed lookup, not a grant over the containing directory.
        Ok(session.optional("SELECT 1 FROM tracks WHERE path=?1 LIMIT 1",[path],|row|row.get::<_,i64>(0))?.is_some())
    }
}
pub(crate) fn contains_local_path(engine:&Domains,path:String,control:&Control)->Result<bool>{engine.run::<ContainsLocalPath>(Owner::Library,path,control)}
struct ChangeTrack;
impl DomainOperation for ChangeTrack {
    type Input=TrackChange;type Output=usize;
    const DECLARATION:&'static OperationDeclaration=&OperationDeclaration{
        name:"library.changeTrack",domains:&[DomainId::Library],reads:&[TableId::Tracks],writes:&[TableId::Tracks],mode:OperationMode::WriteTransaction,
    };
    fn validate(_: &Self::Input)->Result<()>{Ok(())}
}
impl Adapter for ChangeTrack {
    fn execute(session:&Session<'_>,change:TrackChange)->Result<usize>{
        use rusqlite::params;
        match change {
            TrackChange::Metadata{identity,title,artist,album}=>session.execute("UPDATE tracks SET title=?1,artist=?2,album=?3,updated_at=CURRENT_TIMESTAMP WHERE id=?4 OR path=?5",params![title,artist,album,identity.id,identity.path]),
            TrackChange::Duration{identity,duration}=>session.execute("UPDATE tracks SET duration=?1,updated_at=CURRENT_TIMESTAMP WHERE id=?2 OR path=?3",params![duration,identity.id,identity.path]),
            TrackChange::Cover{path,artwork}=>session.execute("UPDATE tracks SET artwork=?1,updated_at=CURRENT_TIMESTAMP WHERE path=?2",params![artwork,path]),
            TrackChange::RepairThumbnail{identity,previous,artwork}=>session.execute(
                "UPDATE tracks SET artwork=?1 WHERE id=?2 AND path=?3 AND artwork=?4",
                params![artwork,identity.id,identity.path,previous]),
            TrackChange::CoverForTrack{identity,artwork}=>{
                let stored:Option<String>=session.optional("SELECT path FROM tracks WHERE id=?1",[identity.id],|row|row.get(0))?;
                match stored.filter(|path|super::track_mapping::normalized_track_path(path)==super::track_mapping::normalized_track_path(&identity.path)) {
                    Some(path)=>session.execute("UPDATE tracks SET artwork=?1,updated_at=CURRENT_TIMESTAMP WHERE id=?2 AND path=?3",params![artwork,identity.id,path]),None=>Ok(0),
                }
            },
            TrackChange::LastPlayed{path,timestamp}=>{
                let paths=session.query("SELECT path FROM tracks",[],|row|row.get::<_,String>(0))?;
                match paths.into_iter().find(|candidate|crate::plugin_host::library_remote::repository::track_mapping::normalized_track_path(candidate)==crate::plugin_host::library_remote::repository::track_mapping::normalized_track_path(&path)) {
                    Some(path)=>session.execute("UPDATE tracks SET last_played_at=?1 WHERE path=?2",params![timestamp,path]),None=>Ok(0),
                }
            },
        }
    }
}
pub(crate) fn change_track(engine:&Domains,change:TrackChange,control:&Control)->Result<usize>{engine.run::<ChangeTrack>(Owner::Library,change,control)}
struct TrackArtworkSource;
impl DomainOperation for TrackArtworkSource {
    type Input=i64;type Output=Option<(String, Option<String>)>;
    const DECLARATION:&'static OperationDeclaration=&OperationDeclaration{name:"library.trackArtworkSource",domains:&[DomainId::Library],reads:&[TableId::Tracks],writes:&[],mode:OperationMode::ReadOnly};
    fn validate(_: &i64)->Result<()>{Ok(())}
}
impl Adapter for TrackArtworkSource {
    fn execute(session:&Session<'_>,id:i64)->Result<Option<(String, Option<String>)>>{Ok(session.query("SELECT path, artwork FROM tracks WHERE id=?1",[id],|row|Ok((row.get(0)?, row.get(1)?)))?.into_iter().next())}
}
pub(crate) fn track_artwork_source(engine:&Domains,id:i64,control:&Control)->Result<Option<(String, Option<String>)>>{engine.run::<TrackArtworkSource>(Owner::Library,id,control)}









pub(crate) mod playback;
