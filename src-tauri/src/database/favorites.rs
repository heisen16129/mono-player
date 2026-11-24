use crate::models::Track;

use rusqlite::Connection;

pub(crate) fn init_table(db: &Connection) -> rusqlite::Result<()> {
    db.execute_batch(
        "CREATE TABLE IF NOT EXISTS favorites (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            identity_key TEXT NOT NULL UNIQUE,
            local_track_id INTEGER REFERENCES tracks(id) ON DELETE SET NULL,
            source_provider_id TEXT,
            source_track_id TEXT,
            snapshot_json TEXT NOT NULL,
            created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
        );
        CREATE INDEX IF NOT EXISTS favorites_local_track ON favorites(local_track_id);",
    )
}

pub(crate) fn identity_key(track: &Track) -> String {
    let remote = track.path.starts_with("plugin://")
        || track.path.to_ascii_lowercase().starts_with("http://")
        || track.path.to_ascii_lowercase().starts_with("https://");
    if remote {
        let provider = track
            .source_provider_id
            .as_deref()
            .filter(|s| !s.is_empty())
            .or(track.source_name.as_deref())
            .unwrap_or("");
        if let Some(id) = track.source_id.as_deref().filter(|s| !s.is_empty()) {
            if !provider.is_empty() {
                return serde_json::json!(["source", provider, id]).to_string();
            }
        }
        return serde_json::json!(["url", track.path]).to_string();
    }
    let path = track.path.replace('\\', "/");
    let path = path
        .strip_prefix("//?/")
        .unwrap_or(&path)
        .trim_end_matches('/');
    serde_json::json!(["local", path.to_lowercase()]).to_string()
}






