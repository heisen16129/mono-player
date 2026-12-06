use crate::{models::{plugin_host::{HostError,Result},sqlite_domain::{DomainId as D,TableId as T,Owner,OperationDeclaration,OperationMode,DomainOperation,ScanCommit}},plugin_host::storage::{domain::{Domains},sqlite::{Adapter,Session,Control}}};
use std::{path::Component,collections::{HashMap, HashSet}};
use crate::plugin_host::library_remote::repository::track_mapping::{normalized_track_path,normalized_music_dir};
use rusqlite::{params_from_iter, types::Value};

struct CommitScan;
impl DomainOperation for CommitScan {
    type Input=ScanCommit;type Output=ScanChanges;
    const DECLARATION:&'static OperationDeclaration=&OperationDeclaration{
        name:"library.commitScan",domains:&[D::Library,D::Favorites,D::Playlists],
        reads:&[T::Tracks,T::Favorites,T::PlaylistTracks],writes:&[T::Tracks,T::Favorites,T::PlaylistTracks],mode:OperationMode::WriteTransaction,
    };
    fn validate(input:&ScanCommit)->Result<()> {
        let prefix=format!("{}/",normalized_track_path(&input.root.to_string_lossy()).trim_end_matches('/'));
        if !input.root.is_absolute() || input.root.components().any(|part|matches!(part,Component::ParentDir)){return Err(HostError::invalid("Invalid scan directory"));}
        for name in input.tracks.iter().map(|entry| &entry.track.path) {
            let path=std::path::Path::new(name);
            if !path.is_absolute() || path.components().any(|part|matches!(part,Component::ParentDir)) || !normalized_track_path(name).starts_with(&prefix){return Err(HostError::invalid("Scanned track is outside its directory"));}
        }
        Ok(())
    }
}
#[derive(Default)]
pub(crate) struct ScanChanges {
    pub(crate) added: usize,
    pub(crate) updated: usize,
    pub(crate) removed: Vec<String>,
}

impl ScanChanges {
    pub(crate) fn changed(&self) -> bool {
        self.added != 0 || self.updated != 0 || !self.removed.is_empty()
    }
}

struct StoredTrack {
    id: i64,
    path: String,
    title: String,
    artist: Option<String>,
    album: Option<String>,
    duration: Option<i64>,
    artwork: Option<String>,
    directory: Option<String>,
    fingerprint: Option<String>,
}

impl Adapter for CommitScan {
    fn execute(session: &Session<'_>, input: ScanCommit) -> Result<ScanChanges> {
        let directory = normalized_music_dir(&input.root);
        let existing = session.query(
            "SELECT id,path,title,artist,album,duration,artwork,music_dir,scan_fingerprint FROM tracks ORDER BY id",
            [],
            |row| Ok(StoredTrack {
                id: row.get(0)?, path: row.get(1)?, title: row.get(2)?, artist: row.get(3)?,
                album: row.get(4)?, duration: row.get(5)?, artwork: row.get(6)?,
                directory: row.get(7)?, fingerprint: row.get(8)?,
            }),
        )?;
        let mut by_path = HashMap::with_capacity(existing.len());
        let mut by_exact_path = HashMap::with_capacity(existing.len());
        for stored in &existing {
            by_path.entry(normalized_track_path(&stored.path)).or_insert(stored);
            by_exact_path.insert(stored.path.as_str(), stored);
        }

        let mut seen = HashSet::new();
        let mut inserts = Vec::new();
        let mut updates = Vec::new();
        let mut backfills = Vec::new();
        let added_at = chrono::Utc::now().format("%Y-%m-%d %H:%M:%S").to_string();
        for scanned in input.tracks {
            let track = scanned.track;
            let key = normalized_track_path(&track.path);
            if !seen.insert(key.clone()) {
                continue;
            }
            let stored = by_exact_path.get(track.path.as_str()).or_else(|| by_path.get(&key)).copied();
            let duration = track.duration.map(i64::try_from).transpose()
                .map_err(|_| HostError::invalid("Scanned duration is out of range"))?;
            let mut artwork = track.artwork;
            let mut fingerprint = scanned.fingerprint;
            if let Some(stored) = stored {
                if fingerprint.is_none() {
                    artwork.clone_from(&stored.artwork);
                    fingerprint.clone_from(&stored.fingerprint);
                }
                let fingerprint_changed = stored.fingerprint.is_some() && stored.fingerprint != fingerprint;
                let fields_changed = stored.path != track.path || stored.title != track.title
                    || stored.artist != track.artist || stored.album != track.album
                    || stored.duration != duration || stored.artwork != artwork
                    || stored.directory.as_deref() != Some(directory.as_str());
                if !fields_changed && !fingerprint_changed {
                    if stored.fingerprint != fingerprint {
                        backfills.push(vec![stored.id.into(), fingerprint.into()]);
                    }
                    continue;
                }
            }
            let mut values = vec![
                track.path.into(), track.title.into(), track.artist.into(), track.album.into(),
                duration.into(), artwork.into(), directory.clone().into(), fingerprint.into(),
            ];
            if let Some(stored) = stored {
                values.push(stored.id.into());
                updates.push(values);
            } else {
                values.extend([Value::from(added_at.clone()), Value::from(input.scan_id.clone())]);
                inserts.push(values);
            }
        }

        let mut deletions = Vec::new();
        let mut removed = Vec::new();
        for stored in existing {
            if stored.directory.as_deref() == Some(directory.as_str())
                && !seen.contains(&normalized_track_path(&stored.path))
            {
                deletions.push(vec![stored.id.into()]);
                removed.push(stored.path);
            }
        }

        let added = execute_batch(session, &inserts,
            "INSERT INTO tracks(path,title,artist,album,duration,artwork,music_dir,scan_fingerprint,added_at,scan_id) VALUES ", "")?;
        let updated = execute_batch(session, &updates,
            "WITH incoming(path,title,artist,album,duration,artwork,music_dir,fingerprint,id) AS (VALUES ",
            ") UPDATE tracks SET path=incoming.path,title=incoming.title,artist=incoming.artist,
                album=incoming.album,duration=incoming.duration,artwork=incoming.artwork,
                music_dir=incoming.music_dir,scan_fingerprint=incoming.fingerprint,updated_at=CURRENT_TIMESTAMP
                FROM incoming WHERE tracks.id=incoming.id")?;
        execute_batch(session, &backfills, "WITH incoming(id,fingerprint) AS (VALUES ",
            ") UPDATE tracks SET scan_fingerprint=incoming.fingerprint FROM incoming WHERE tracks.id=incoming.id")?;
        execute_batch(session, &deletions, "WITH incoming(id) AS (VALUES ",
            ") DELETE FROM tracks WHERE id IN (SELECT id FROM incoming)")?;
        Ok(ScanChanges { added, updated, removed })
    }
}

fn execute_batch(session: &Session<'_>, rows: &[Vec<Value>], prefix: &str, suffix: &str) -> Result<usize> {
    let Some(first) = rows.first() else { return Ok(0); };
    let placeholders = format!("({})", vec!["?"; first.len()].join(","));
    rows.chunks(900 / first.len()).try_fold(0, |count, chunk| {
        let values = vec![placeholders.as_str(); chunk.len()].join(",");
        let sql = format!("{prefix}{values}{suffix}");
        session.execute(&sql, params_from_iter(chunk.iter().flatten())).map(|written| count + written)
    })
}

pub(crate) fn commit_scan(engine: &Domains, input: ScanCommit, control: &Control) -> Result<ScanChanges> {
    engine.run::<CommitScan>(Owner::Library, input, control)
}

#[cfg(test)]
mod tests;
