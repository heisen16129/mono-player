//! Small local preference records for isolated Web wallpapers, not their desktop saves.
use crate::plugin_host::storage_files::{local as fs, LocalFile};
use std::{collections::BTreeMap, io::Read, path::{Path, PathBuf}, sync::Mutex};

pub(super) const MAX_BYTES: usize = 48 * 1024;
const MAX_ITEMS: usize = 96;
// Serializes restores with a last write from a retiring loopback session.
static DISK: Mutex<()> = Mutex::new(());

#[derive(Default, serde::Deserialize, serde::Serialize)]
pub(super) struct Snapshot {
    pub(super) sequence: u64,
    pub(super) items: BTreeMap<String, String>,
}

fn credential_key(key: &str) -> bool {
    let key = key.to_ascii_lowercase();
    ["password", "secret", "credential", "accesstoken", "access_token", "refresh_token", "api_key", "apikey"]
        .iter().any(|word| key.contains(word))
}

impl Snapshot {
    fn sanitize(&mut self) -> bool {
        if self.items.len() > MAX_ITEMS { return false; }
        self.items.retain(|key, _| key.len() <= 256 && !credential_key(key));
        serde_json::to_vec(&self.items).is_ok_and(|bytes| bytes.len() <= MAX_BYTES)
    }
}

pub(super) struct SavedWallpaper {
    path: PathBuf,
    draft: Mutex<Snapshot>,
}

impl SavedWallpaper {
    pub(super) fn load(data: &Path, project_id: &str) -> Option<Self> {
        if project_id.len() != 16 || !project_id.bytes().all(|b| b.is_ascii_hexdigit()) { return None; }
        let path = data.join("wallpaper-web-state").join(format!("{project_id}.json"));
        let _guard = DISK.lock().ok()?;
        let items = (|| {
            let mut bytes = Vec::new();
            LocalFile::read(&path).ok()?.take((MAX_BYTES + 1) as u64).read_to_end(&mut bytes).ok()?;
            if bytes.len() > MAX_BYTES { return None; }
            let mut value = Snapshot { sequence: 0, items: serde_json::from_slice(&bytes).ok()? };
            value.sanitize().then_some(value.items)
        })().unwrap_or_default();
        Some(Self { path, draft: Mutex::new(Snapshot { sequence: 0, items }) })
    }

    pub(super) fn script_state(&self) -> String {
        self.draft.lock().ok().and_then(|saved| serde_json::to_string(&*saved).ok())
            .unwrap_or_else(|| r#"{"sequence":0,"items":{}}"#.into())
            .replace('<', "\\u003c").replace('>', "\\u003e").replace('&', "\\u0026")
            .replace('\u{2028}', "\\u2028").replace('\u{2029}', "\\u2029")
    }

    pub(super) fn save(&self, mut next: Snapshot, live: impl Fn() -> bool) -> Result<(), tauri::http::StatusCode> {
        use tauri::http::StatusCode as Status;
        if !next.sanitize() { return Err(Status::PAYLOAD_TOO_LARGE); }
        let _guard = DISK.lock().map_err(|_| Status::SERVICE_UNAVAILABLE)?;
        let mut draft = self.draft.lock().map_err(|_| Status::SERVICE_UNAVAILABLE)?;
        if !live() { return Err(Status::NOT_FOUND); }
        if next.sequence <= draft.sequence { return Ok(()); }
        if next.items != draft.items {
            let directory = self.path.parent().ok_or(Status::INTERNAL_SERVER_ERROR)?;
            fs::create_dir_all(directory).map_err(|_| Status::SERVICE_UNAVAILABLE)?;
            let bytes = serde_json::to_vec(&next.items).map_err(|_| Status::BAD_REQUEST)?;
            fs::write(&self.path, bytes).map_err(|_| Status::SERVICE_UNAVAILABLE)?;
        }
        *draft = next;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn wallpaper_local_storage_restores_only_its_project_and_ignores_old_updates() {
        let root = std::env::temp_dir().join(format!("mono-wallpaper-save-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir(&root).unwrap();
        let project = "1234567890abcdef";
        let storage = SavedWallpaper::load(&root, project).unwrap();
        assert!(SavedWallpaper::load(&root, "../outside").is_none());
        let items = |value: &str| BTreeMap::from([("wardrobe".into(), value.into()), ("password".into(), "no".into())]);
        storage.save(Snapshot { sequence: 3, items: items("shirt </script>") }, || true).unwrap();
        storage.save(Snapshot { sequence: 2, items: items("stale") }, || true).unwrap();
        assert!(storage.save(Snapshot { sequence: 4, items: items("late") }, || false).is_err());
        let reopened = SavedWallpaper::load(&root, project).unwrap().script_state();
        assert!(reopened.contains("shirt \\u003c/script\\u003e"));
        assert!(!reopened.contains("password"));
        let other = SavedWallpaper::load(&root, "234567890abcdef0").unwrap().script_state();
        assert!(!other.contains("shirt"));
        storage.save(Snapshot { sequence: 5, items: BTreeMap::new() }, || true).unwrap();
        assert!(!SavedWallpaper::load(&root, project).unwrap().script_state().contains("shirt"));
        std::fs::remove_file(root.join("wallpaper-web-state").join(format!("{project}.json"))).unwrap();
        std::fs::remove_dir(root.join("wallpaper-web-state")).unwrap();
        std::fs::remove_dir(root).unwrap();
    }
}
