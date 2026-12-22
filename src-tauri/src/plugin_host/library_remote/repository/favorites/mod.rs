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
    if is_remote_path(&track.path) {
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
    }
    library_identity_key(&track.path)
}

fn is_remote_path(path: &str) -> bool {
    path.starts_with("plugin://")
        || path.to_ascii_lowercase().starts_with("http://")
        || path.to_ascii_lowercase().starts_with("https://")
}

pub(super) fn library_identity_key(path: &str) -> String {
    if is_remote_path(path) {
        return serde_json::json!(["url", path]).to_string();
    }
    let path = path.replace('\\', "/");
    let path = path
        .strip_prefix("//?/")
        .unwrap_or(&path)
        .trim_end_matches('/');
    serde_json::json!(["local", path.to_lowercase()]).to_string()
}






