use super::{ReadTracks,List};
use crate::plugin_host::library_remote::models::collections::LibrarySearchResult;
use crate::plugin_host::library_remote::models::collections::LibraryStatistics;
use crate::models::plugin_host::Result;
use crate::models::plugin_host::HostError;
use crate::models::plugin_host::ErrorCode;
use crate::models::sqlite_domain::DomainOperation;
use crate::models::sqlite_domain::OperationDeclaration;
use crate::models::sqlite_domain::OperationMode;
use crate::models::sqlite_domain::DomainId;
use crate::models::sqlite_domain::TableId;
use crate::models::sqlite_domain::Owner;
use crate::models::sqlite_domain::LibraryStatisticsQuery;
use crate::plugin_host::storage::domain::Domains;
use crate::plugin_host::storage::sqlite::Adapter;
use crate::plugin_host::storage::sqlite::Session;
use crate::plugin_host::storage::sqlite::Control;

pub(crate) struct GroupQuery {
    group: Group,
    query: String,
}

impl GroupQuery {
    pub(crate) fn parse(method: &str, params: &serde_json::Value) -> Result<Self> {
        let invalid = || HostError::invalid("Invalid library group parameters");
        let name = || params["name"].as_str().map(str::trim).filter(|name| !name.is_empty()).map(str::to_owned).ok_or_else(invalid);
        let group = match method {
            "library.listAlbumTracks" => Group::Album { name: name()? },
            "library.listArtistTracks" if params.get("name").is_some_and(serde_json::Value::is_null) => Group::Artist { name: None },
            "library.listArtistTracks" => Group::Artist { name: Some(name()?) },
            "library.listFolderTracks" => {
                let path = params["path"].as_str().filter(|path| std::path::Path::new(path).is_absolute()).ok_or_else(invalid)?;
                Group::Folder { path: path.to_owned() }
            }
            _ => return Err(invalid()),
        };
        let query = params["query"].as_str().unwrap_or_default().trim().to_lowercase();
        Ok(Self { group, query })
    }
}

enum Group {
    Album { name: String },
    Artist { name: Option<String> },
    Folder { path: String },
}

pub(crate) fn group_tracks(engine: &Domains, input: GroupQuery, control: &Control) -> Result<Vec<crate::models::Track>> {
    let mut tracks = super::read(engine, List::All, control)?;
    let query = input.query;
    let prefix = match &input.group {
        Group::Folder { path } => Some(format!("{}/", super::super::library_statistics::normalized_path(path))),
        _ => None,
    };
    tracks.retain(|track| {
        if !super::super::library_search::matches_query(track, &query) {
            return false;
        }
        match &input.group {
            Group::Album { name } => track.album.as_deref().map(str::trim) == Some(name.trim()),
            Group::Artist { name } => {
                let artists = crate::models::artist_names(track.artist.as_deref().unwrap_or_default());
                match name {
                    Some(name) => artists.iter().any(|artist| artist == name.trim()),
                    None => artists.is_empty(),
                }
            }
            Group::Folder { .. } => prefix.as_ref().is_some_and(|prefix|
                super::super::library_statistics::normalized_path(&track.path).starts_with(prefix)
            ),
        }
    });
    if matches!(&input.group, Group::Artist { .. }) {
        // Keep the previous artist view ordering (SQLite COLLATE NOCASE, then title).
        tracks.sort_by_cached_key(|track| (track.title.to_ascii_lowercase(), track.title.clone()));
    }
    Ok(tracks)
}

struct Search;
impl DomainOperation for Search {
    type Input=String;type Output=LibrarySearchResult;
    const DECLARATION:&'static OperationDeclaration=&OperationDeclaration{name:"library.search",domains:&[DomainId::Library],reads:&[TableId::Tracks],writes:&[],mode:OperationMode::ReadOnly};
    fn validate(_: &String)->Result<()>{Ok(())}
}
impl Adapter for Search {
    fn execute(session:&Session<'_>,query:String)->Result<LibrarySearchResult>{
        Ok(crate::plugin_host::library_remote::repository::library_search::from_lists(ReadTracks::execute(session,List::All)?,ReadTracks::execute(session,List::Latest)?,ReadTracks::execute(session,List::Recent)?,&query))
    }
}
struct Statistics;
impl DomainOperation for Statistics {
    type Input=LibraryStatisticsQuery;type Output=LibraryStatistics;
    const DECLARATION:&'static OperationDeclaration=&OperationDeclaration{name:"library.statistics",domains:&[DomainId::Library],reads:&[TableId::Tracks],writes:&[],mode:OperationMode::ReadOnly};
    fn validate(_: &Self::Input)->Result<()>{Ok(())}
}
impl Adapter for Statistics {
    fn execute(session:&Session<'_>,input:LibraryStatisticsQuery)->Result<LibraryStatistics>{
        crate::plugin_host::library_remote::repository::library_statistics::build(ReadTracks::execute(session,List::All)?,&input.directories,&input.query,&input.unknown_artist,|json|{
            session.query(crate::plugin_host::library_remote::repository::library_queries::ARTIST_ORDER,[json],|row|Ok((row.get(0)?,row.get(1)?))).map_err(|error|error.to_string())
        }).map_err(|error|HostError::new(ErrorCode::Internal,error))
    }
}
pub(crate) fn search(engine:&Domains,query:String,control:&Control)->Result<LibrarySearchResult>{engine.run::<Search>(Owner::Library,query,control)}
pub(crate) fn statistics(engine:&Domains,input:LibraryStatisticsQuery,control:&Control)->Result<LibraryStatistics>{engine.run::<Statistics>(Owner::Library,input,control)}

struct Overview;
impl DomainOperation for Overview {
    type Input = ();
    type Output = (usize, usize, usize);
    const DECLARATION: &'static OperationDeclaration = &OperationDeclaration {
        name: "library.overview", domains: &[DomainId::Library], reads: &[TableId::Tracks], writes: &[], mode: OperationMode::ReadOnly,
    };
    fn validate(_: &()) -> Result<()> { Ok(()) }
}
impl Adapter for Overview {
    fn execute(session: &Session<'_>, _: ()) -> Result<Self::Output> {
        use super::super::library_queries::{LATEST, RECENT};
        let sql = format!("SELECT (SELECT COUNT(*) FROM tracks), (SELECT COUNT(*) FROM ({LATEST})), (SELECT COUNT(*) FROM ({RECENT}))");
        session.optional(&sql, [], |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)))
            .map(|value| value.unwrap_or_default())
    }
}
pub(crate) fn overview(engine: &Domains, control: &Control) -> Result<(usize, usize, usize)> {
    engine.run::<Overview>(Owner::Library, (), control)
}
pub(crate) fn folder_summaries(engine: &Domains, directories: &[String], control: &Control) -> Result<Vec<crate::plugin_host::library_remote::models::collections::FolderStatistics>> {
    Ok(super::super::library_statistics::folder_summaries(&super::read(engine, List::All, control)?, directories))
}
