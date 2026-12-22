//! Public queries stay in the existing library domain and SQLite backend.
use crate::plugin_host::library_remote::models::library_api::*;
use crate::{models::{plugin_host::{HostError, Result}, sqlite_domain::{DomainOperation, OperationDeclaration, OperationMode, DomainId, TableId, Owner}}, plugin_host::storage::{domain::Domains, sqlite::{Adapter, Session, Control}}};
struct PlaybackTrack;
impl DomainOperation for PlaybackTrack {
    type Input=TrackQuery; type Output=Option<crate::models::Track>;
    const DECLARATION:&'static OperationDeclaration=&OperationDeclaration{name:"library.playbackTrack",domains:&[DomainId::Library],reads:&[TableId::Tracks],writes:&[],mode:OperationMode::ReadOnly};
    fn validate(input:&Self::Input)->Result<()>{if input.track_id>0{Ok(())}else{Err(HostError::invalid("Invalid library track ID"))}}
}
impl Adapter for PlaybackTrack {
    fn execute(session:&Session<'_>,input:TrackQuery)->Result<Self::Output>{
        session.optional("SELECT id,path,title,artist,album,duration,added_at,scan_id,artwork,last_played_at FROM tracks WHERE id=?1",[input.track_id],crate::plugin_host::library_remote::repository::track_mapping::track_from_row)
    }
}
pub(crate) fn playback_track(domains:&Domains,input:TrackQuery,control:&Control)->Result<Option<crate::models::Track>>{domains.run::<PlaybackTrack>(Owner::Library,input,control)}

type LibraryPaths = std::collections::HashMap<i64, String>;

enum PathSelection {
    Tracks(Vec<i64>),
    LibraryOrder,
}

struct ReadLibraryPaths;

impl DomainOperation for ReadLibraryPaths {
    type Input = PathSelection;
    type Output = Vec<(i64, String)>;
    const DECLARATION: &'static OperationDeclaration = &OperationDeclaration {
        name: "library.readPlaybackPaths",
        domains: &[DomainId::Library],
        reads: &[TableId::Tracks],
        writes: &[],
        mode: OperationMode::ReadOnly,
    };
    fn validate(_: &Self::Input) -> Result<()> { Ok(()) }
}

impl Adapter for ReadLibraryPaths {
    fn execute(session: &Session<'_>, selection: PathSelection) -> Result<Self::Output> {
        let path = |row: &rusqlite::Row<'_>| Ok((row.get(0)?, row.get(1)?));
        match selection {
            PathSelection::Tracks(ids) => {
                let ids = serde_json::to_string(&ids).map_err(|_| HostError::invalid("Invalid track IDs"))?;
                session.query("SELECT id, path FROM tracks WHERE id IN (SELECT value FROM json_each(?1))", [ids], path)
            }
            PathSelection::LibraryOrder => session.query("SELECT id, path FROM tracks ORDER BY added_at DESC, id DESC", [], path),
        }
    }
}

pub(crate) fn library_paths(domains: &Domains, ids: Vec<i64>, control: &Control) -> Result<LibraryPaths> {
    domains.run::<ReadLibraryPaths>(Owner::Library, PathSelection::Tracks(ids), control)
        .map(|paths| paths.into_iter().collect())
}

pub(crate) fn library_queue_order(domains: &Domains, control: &Control) -> Result<Vec<(i64, String)>> {
    domains.run::<ReadLibraryPaths>(Owner::Library, PathSelection::LibraryOrder, control)
}

struct ReadPlaybackTracks;

impl DomainOperation for ReadPlaybackTracks {
    type Input = Vec<i64>;
    type Output = Vec<crate::models::Track>;
    const DECLARATION: &'static OperationDeclaration = &OperationDeclaration {
        name: "library.readPlaybackTracks", domains: &[DomainId::Library],
        reads: &[TableId::Tracks], writes: &[], mode: OperationMode::ReadOnly,
    };
    fn validate(_: &Self::Input) -> Result<()> { Ok(()) }
}

impl Adapter for ReadPlaybackTracks {
    fn execute(session: &Session<'_>, ids: Vec<i64>) -> Result<Self::Output> {
        let ids = serde_json::to_string(&ids).map_err(|_| HostError::invalid("Invalid track IDs"))?;
        session.query(
            "SELECT id,path,title,artist,album,duration,added_at,scan_id,artwork,last_played_at FROM tracks
             WHERE id IN (SELECT value FROM json_each(?1))", [ids],
            crate::plugin_host::library_remote::repository::track_mapping::track_from_row,
        )
    }
}

pub(crate) fn playback_tracks(domains: &Domains, ids: Vec<i64>, control: &Control) -> Result<Vec<crate::models::Track>> {
    domains.run::<ReadPlaybackTracks>(Owner::Library, ids, control)
}
