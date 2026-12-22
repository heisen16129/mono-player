use super::{favorites::library_identity_key, library_queries, library_search::matches_metadata,
    library_statistics::normalized_path};
use crate::{
    models::{artist_names, plugin_host::{HostError, Result}, sqlite_domain::{
        DomainId, DomainOperation, OperationDeclaration, OperationMode, Owner, TableId,
    }},
    plugin_host::{
        playback_remote::player::queue_source::{QueueOrigin, QueueSource},
        storage::{domain::Domains, sqlite::{Adapter, Control, Session}},
    },
};
use rusqlite::{functions::FunctionFlags, Connection};

#[derive(serde::Deserialize)]
struct SavedMetadata {
    title: String,
    #[serde(default, deserialize_with = "crate::models::deserialize_artist_string")]
    artist: Option<String>,
    album: Option<String>,
}

// SQLite's built-in case conversion is ASCII-only. Use the same matching
// functions as the track loaders, while returning only the aggregate count.
pub(crate) fn register_functions(db: &Connection) -> rusqlite::Result<()> {
    let flags = FunctionFlags::SQLITE_UTF8 | FunctionFlags::SQLITE_DETERMINISTIC;
    db.create_scalar_function("mono_matches_track", 4, flags, |args| {
        let title: String = args.get(0)?;
        let artist: Option<String> = args.get(1)?;
        let album: Option<String> = args.get(2)?;
        let query: String = args.get(3)?;
        Ok(matches_metadata(&title, artist.as_deref(), album.as_deref(), &query))
    })?;
    db.create_scalar_function("mono_matches_saved_track", 2, flags, |args| {
        let snapshot: String = args.get(0)?;
        let query: String = args.get(1)?;
        let track: SavedMetadata = serde_json::from_str(&snapshot)
            .map_err(|error| rusqlite::Error::UserFunctionError(Box::new(error)))?;
        Ok(matches_metadata(&track.title, track.artist.as_deref(), track.album.as_deref(), &query))
    })?;
    db.create_scalar_function("mono_library_identity", 1, flags, |args| {
        Ok(library_identity_key(&args.get::<String>(0)?))
    })?;
    db.create_scalar_function("mono_album_matches", 2, flags, |args| {
        let album: Option<String> = args.get(0)?;
        let name: String = args.get(1)?;
        Ok(album.as_deref().map(str::trim) == Some(name.as_str()))
    })?;
    db.create_scalar_function("mono_artist_matches", 2, flags, |args| {
        let artist: Option<String> = args.get(0)?;
        let name: Option<String> = args.get(1)?;
        let artists = artist_names(artist.as_deref().unwrap_or_default());
        Ok(match name {
            Some(name) => artists.contains(&name),
            None => artists.is_empty(),
        })
    })?;
    db.create_scalar_function("mono_folder_matches", 2, flags, |args| {
        let path: String = args.get(0)?;
        let prefix: String = args.get(1)?;
        Ok(normalized_path(&path).starts_with(&prefix))
    })?;
    Ok(())
}

pub(crate) fn count(engine: &Domains, origin: &QueueOrigin, control: &Control) -> Result<usize> {
    match &origin.source {
        QueueSource::Downloads => crate::plugin_host::downloads_remote::repository::downloads_domain::playback::count(
            engine, origin.query.clone(), control,
        ),
        QueueSource::Favorites | QueueSource::Playlist { .. } => {
            engine.run::<CountCollection>(Owner::Library, origin.clone(), control)
        }
        _ => engine.run::<CountLibrary>(Owner::Library, origin.clone(), control),
    }
}

struct CountLibrary;
impl DomainOperation for CountLibrary {
    type Input = QueueOrigin;
    type Output = usize;
    const DECLARATION: &'static OperationDeclaration = &OperationDeclaration {
        name: "library.countPlaybackTracks", domains: &[DomainId::Library],
        reads: &[TableId::Tracks], writes: &[], mode: OperationMode::ReadOnly,
    };
    fn validate(_: &QueueOrigin) -> Result<()> { Ok(()) }
}

impl Adapter for CountLibrary {
    fn execute(session: &Session<'_>, origin: QueueOrigin) -> Result<usize> {
        let (rows, predicate, value) = match origin.source {
            QueueSource::All => ("tracks", "?2 IS NULL", None),
            QueueSource::Latest => (library_queries::LATEST, "?2 IS NULL", None),
            QueueSource::Recent => (library_queries::RECENT, "?2 IS NULL", None),
            QueueSource::Album { name } => ("tracks", "mono_album_matches(album, ?2)", Some(name)),
            QueueSource::Artist { name } => ("tracks", "mono_artist_matches(artist, ?2)", name),
            QueueSource::Folder { path } => ("tracks", "mono_folder_matches(path, ?2)", Some(format!("{}/", normalized_path(&path)))),
            _ => return Err(HostError::invalid("Invalid library count source")),
        };
        let sql = format!("SELECT COUNT(*) FROM ({rows}) WHERE {predicate}
            AND (?1 = '' OR mono_matches_track(title, artist, album, ?1))");
        session.one(&sql, rusqlite::params![origin.query, value], |row| row.get(0))
    }
}

struct CountCollection;
impl DomainOperation for CountCollection {
    type Input = QueueOrigin;
    type Output = usize;
    const DECLARATION: &'static OperationDeclaration = &OperationDeclaration {
        name: "collections.countPlaybackTracks",
        domains: &[DomainId::Library, DomainId::Favorites, DomainId::Playlists],
        reads: &[TableId::Tracks, TableId::Favorites, TableId::PlaylistTracks],
        writes: &[], mode: OperationMode::ReadOnly,
    };
    fn validate(_: &QueueOrigin) -> Result<()> { Ok(()) }
}

impl Adapter for CountCollection {
    fn execute(session: &Session<'_>, origin: QueueOrigin) -> Result<usize> {
        let (table, predicate, playlist) = match origin.source {
            QueueSource::Favorites => ("favorites", "?1 IS NULL", None),
            QueueSource::Playlist { id } => ("playlist_tracks", "item.playlist_id = ?1", Some(id)),
            _ => return Err(HostError::invalid("Invalid collection count source")),
        };
        if origin.query.is_empty() {
            let sql = format!("SELECT COUNT(*) FROM {table} item WHERE {predicate}");
            return session.one(&sql, [playlist], |row| row.get(0));
        }
        // The collection loader overlays saved snapshots with matching library
        // rows, keeping the last row in the library's descending order.
        let sql = format!("WITH current_tracks AS (
                SELECT title, artist, album, mono_library_identity(path) AS identity_key,
                    ROW_NUMBER() OVER (PARTITION BY mono_library_identity(path) ORDER BY added_at, id) AS rank
                FROM tracks
            )
            SELECT COUNT(*) FROM {table} item
            LEFT JOIN current_tracks AS current ON current.identity_key = item.identity_key AND current.rank = 1
            WHERE {predicate} AND CASE WHEN current.rank IS NULL
                THEN mono_matches_saved_track(item.snapshot_json, ?2)
                ELSE mono_matches_track(current.title, current.artist, current.album, ?2)
            END");
        session.one(&sql, rusqlite::params![playlist, origin.query], |row| row.get(0))
    }
}
