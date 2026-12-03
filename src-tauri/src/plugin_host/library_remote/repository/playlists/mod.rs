
use rusqlite::Connection;

pub(crate) fn init_tables(db: &Connection) -> rusqlite::Result<()> {
    db.execute_batch(
        "CREATE TABLE IF NOT EXISTS playlists (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL UNIQUE CHECK(length(trim(name)) > 0),
        cover TEXT,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS playlist_tracks (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        playlist_id TEXT NOT NULL REFERENCES playlists(id) ON DELETE CASCADE,
        identity_key TEXT NOT NULL,
        local_track_id INTEGER REFERENCES tracks(id) ON DELETE SET NULL,
        snapshot_json TEXT NOT NULL,
        position INTEGER NOT NULL,
        UNIQUE(playlist_id, identity_key)
    );
    CREATE INDEX IF NOT EXISTS playlist_tracks_order ON playlist_tracks(playlist_id, position);
    CREATE INDEX IF NOT EXISTS playlist_tracks_local ON playlist_tracks(local_track_id);",
    )
}










