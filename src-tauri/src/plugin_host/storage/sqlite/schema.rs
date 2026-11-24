//! Required current columns; defaults remain owned by each domain schema.
use crate::models::plugin_host::{ErrorCode,HostError,Result};
use rusqlite::Connection;

pub(super) fn validate(db:&Connection)->Result<()> {
    for sql in REQUIRED_COLUMNS {
        db.prepare(sql).map_err(|_|HostError::new(ErrorCode::Unsupported,"Unsupported SQLite table structure"))?;
    }
    Ok(())
}
const REQUIRED_COLUMNS:&[&str]=&[
    "SELECT download_records.id,download_records.run_id,download_records.created_at,download_records.payload FROM download_records LIMIT 0",
    "SELECT favorites.id,favorites.identity_key,favorites.local_track_id,favorites.source_provider_id,favorites.source_track_id,favorites.snapshot_json,favorites.created_at FROM favorites LIMIT 0",
    "SELECT library_directories.id,library_directories.paths_json FROM library_directories LIMIT 0",
    "SELECT playback_session.id,playback_session.payload FROM playback_session LIMIT 0",
    "SELECT playlist_tracks.id,playlist_tracks.playlist_id,playlist_tracks.identity_key,playlist_tracks.local_track_id,playlist_tracks.snapshot_json,playlist_tracks.position FROM playlist_tracks LIMIT 0",
    "SELECT playlists.id,playlists.name,playlists.cover,playlists.created_at,playlists.updated_at FROM playlists LIMIT 0",
    "SELECT plugin_host_config.plugin_id,plugin_host_config.revision,plugin_host_config.value FROM plugin_host_config LIMIT 0",
    "SELECT plugin_host_media.id,plugin_host_media.parent,plugin_host_media.nonce,plugin_host_media.download FROM plugin_host_media LIMIT 0",
    "SELECT plugin_host_meta.key,plugin_host_meta.value FROM plugin_host_meta LIMIT 0",
    "SELECT plugin_host_operation_meta.version FROM plugin_host_operation_meta LIMIT 0",
    "SELECT plugin_host_operations.sequence,plugin_host_operations.plugin_id,plugin_host_operations.revision,plugin_host_operations.module,plugin_host_operations.operation_id,plugin_host_operations.instance_id,plugin_host_operations.service_id,plugin_host_operations.method,plugin_host_operations.provider_revision,plugin_host_operations.phase,plugin_host_operations.cancel_requested,plugin_host_operations.finished,plugin_host_operations.completed,plugin_host_operations.total,plugin_host_operations.created_at,plugin_host_operations.updated_at FROM plugin_host_operations LIMIT 0",
    "SELECT plugin_host_packages.id,plugin_host_packages.manifest,plugin_host_packages.revision,plugin_host_packages.trust,plugin_host_packages.desired,plugin_host_packages.data_version,plugin_host_packages.grants FROM plugin_host_packages LIMIT 0",
    "SELECT plugin_host_records.plugin_id,plugin_host_records.collection,plugin_host_records.key,plugin_host_records.value,plugin_host_records.revision,plugin_host_records.updated_at FROM plugin_host_records LIMIT 0",
    "SELECT plugin_host_retained_data.id,plugin_host_retained_data.data_version FROM plugin_host_retained_data LIMIT 0",
    "SELECT plugin_host_storage_allowance.plugin_id,plugin_host_storage_allowance.extra_keys,plugin_host_storage_allowance.extra_bytes,plugin_host_storage_allowance.extra_value FROM plugin_host_storage_allowance LIMIT 0",
    "SELECT plugin_host_storage_changes.plugin_id,plugin_host_storage_changes.revision,plugin_host_storage_changes.collection,plugin_host_storage_changes.key,plugin_host_storage_changes.kind FROM plugin_host_storage_changes LIMIT 0",
    "SELECT plugin_host_storage_clock.plugin_id,plugin_host_storage_clock.revision FROM plugin_host_storage_clock LIMIT 0",
    "SELECT plugin_host_values.plugin_id,plugin_host_values.key,plugin_host_values.value FROM plugin_host_values LIMIT 0",
    "SELECT search_history.id,search_history.keyword FROM search_history LIMIT 0",
    "SELECT tracks.id,tracks.path,tracks.title,tracks.artist,tracks.album,tracks.duration,tracks.updated_at,tracks.added_at,tracks.is_missing,tracks.scan_id,tracks.artwork,tracks.music_dir,tracks.last_played_at FROM tracks LIMIT 0",
];
