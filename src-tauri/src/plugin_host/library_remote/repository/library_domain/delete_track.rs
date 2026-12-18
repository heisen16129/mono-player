use crate::models::{
    plugin_host::{ErrorCode, HostError, Result},
    sqlite_domain::{DomainId as D, DomainOperation, OperationDeclaration, OperationMode, Owner, TableId as T},
    Track,
};
use crate::plugin_host::storage::{
    domain::Domains,
    sqlite::{Adapter, Control, Session},
};
use rusqlite::params;

struct DeleteTrack;

impl DomainOperation for DeleteTrack {
    type Input = Track;
    type Output = ();
    const DECLARATION: &'static OperationDeclaration = &OperationDeclaration {
        name: "library.deleteLocalTrack",
        domains: &[D::Library, D::Favorites, D::Playlists],
        reads: &[T::Tracks, T::Favorites, T::PlaylistTracks, T::Playlists],
        writes: &[T::Tracks, T::Favorites, T::PlaylistTracks, T::Playlists],
        mode: OperationMode::WriteTransaction,
    };

    fn validate(_: &Track) -> Result<()> { Ok(()) }
}

impl Adapter for DeleteTrack {
    fn execute(session: &Session<'_>, track: Track) -> Result<()> {
        let path: Option<String> = session.optional("SELECT path FROM tracks WHERE id=?1", [track.id], |row| row.get(0))?;
        if path.as_deref() != Some(track.path.as_str()) {
            return Err(HostError::new(ErrorCode::Conflict, "歌曲记录已变更，请重新扫描"));
        }
        let key = super::super::favorites::identity_key(&track);
        session.execute("DELETE FROM favorites WHERE local_track_id=?1 OR identity_key=?2", params![track.id, key])?;
        session.execute(
            "UPDATE playlists SET updated_at=?3 WHERE id IN
             (SELECT playlist_id FROM playlist_tracks WHERE local_track_id=?1 OR identity_key=?2)",
            params![track.id, key, chrono::Utc::now().timestamp_millis()],
        )?;
        session.execute("DELETE FROM playlist_tracks WHERE local_track_id=?1 OR identity_key=?2", params![track.id, key])?;
        session.execute("DELETE FROM tracks WHERE id=?1", [track.id])?;
        Ok(())
    }
}

pub(crate) fn commit(engine: &Domains, track: Track, control: &Control) -> Result<()> {
    engine.run::<DeleteTrack>(Owner::Library, track, control)
}
