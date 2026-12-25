use std::{
    fs::{self, File, OpenOptions},
    io::{self, Error, ErrorKind},
    os::windows::fs::MetadataExt,
    path::{Path, PathBuf},
};
use uuid::Uuid;

const MARKER: &str = ".mono-player-v1";

fn checked(path: &Path) -> io::Result<fs::Metadata> {
    let info = fs::symlink_metadata(path)?;
    if info.file_attributes()
        & windows_sys::Win32::Storage::FileSystem::FILE_ATTRIBUTE_REPARSE_POINT
        != 0
    {
        return Err(Error::other(format!(
            "不自动迁移链接或联接目录：{}",
            path.display()
        )));
    }
    Ok(info)
}

fn copy_tree(source: &Path, target: &Path) -> io::Result<()> {
    let info = checked(source)?;
    if info.is_dir() {
        fs::create_dir(target)?;
        for entry in fs::read_dir(source)? {
            let entry = entry?;
            copy_tree(&entry.path(), &target.join(entry.file_name()))?;
        }
    } else if !info.is_file() || target.try_exists()? || fs::copy(source, target)? != info.len() {
        return Err(Error::other(format!("无法完整复制 {}", source.display())));
    }
    Ok(())
}

fn import(stage: &Path, roaming: &Path, local: &Path) -> io::Result<()> {
    let database = stage.join("database");
    let cache = stage.join("cache");
    fs::create_dir(&database)?;
    fs::create_dir(&cache)?;
    fs::create_dir(stage.join("webview"))?;
    if roaming.try_exists()? {
        for entry in fs::read_dir(roaming)? {
            let entry = entry?;
            let name = entry.file_name();
            let dest = match name.to_str() {
                Some(
                    "library-host.lock"
                    | "mcp-bridge.json"
                    | "plugin-node-programs"
                    | "mono.sqlite-shm",
                ) => continue,
                Some(
                    "mono.sqlite"
                    | "mono.sqlite-wal"
                    | "mono.sqlite-journal"
                    | "music-player.sqlite"
                    | "music-player.sqlite-wal"
                    | "music-player.sqlite-journal",
                ) => &database,
                Some("music-player.sqlite-shm") => continue,
                _ => stage,
            };
            copy_tree(&entry.path(), &dest.join(name))?;
        }
    }
    // WebView2 and generated Node workers recreate their machine-specific state.
    for name in ["mono-cache", "plugins", "demucs"] {
        let source = local.join(name);
        if source.try_exists()? {
            let target = if name == "demucs" {
                stage.join("models")
            } else {
                cache.join(name)
            };
            copy_tree(&source, &target)?;
        }
    }
    let db = database.join("mono.sqlite");
    if db.try_exists()? {
        let connection = rusqlite::Connection::open(&db).map_err(Error::other)?;
        let result: String = connection
            .query_row("PRAGMA quick_check", [], |row| row.get(0))
            .map_err(Error::other)?;
        if result != "ok" {
            return Err(Error::other("曲库副本完整性检查失败"));
        }
    }
    File::create_new(stage.join(MARKER))?.sync_all()
}

pub(super) fn select(install: &Path, roaming: &Path, local: &Path) -> io::Result<Option<PathBuf>> {
    select_root(&install.join("data"), roaming, local)
}

/// The development carrier may use a stable, per-identifier directory outside target/.
pub(super) fn select_root(root: &Path, roaming: &Path, local: &Path) -> io::Result<Option<PathBuf>> {
    let root = root.to_owned();
    let install = root.parent().ok_or_else(|| Error::other("缺少数据目录父路径"))?;
    if root.try_exists()? {
        if !checked(&root)?.is_dir() || !root.join(MARKER).try_exists()? {
            return Ok(None);
        }
        if !checked(&root.join(MARKER))?.is_file() {
            return Err(Error::other("便携数据标记异常"));
        }
        // Cache and WebView profiles may be cleared independently of the library.
        for name in ["cache", "webview"] {
            fs::create_dir_all(root.join(name))?;
        }
        // Once migrated, never silently open an older AppData database.
        for path in [
            root.clone(),
            root.join("database"),
            root.join("cache"),
            root.join("webview"),
        ] {
            if !checked(&path)?.is_dir() {
                return Err(Error::other("便携数据目录异常"));
            }
            let probe = path.join(format!(".write-{:016x}", Uuid::new_v4().as_u128() >> 64));
            drop(File::create_new(&probe)?);
            fs::remove_file(probe)?;
        }
        return Ok(Some(root));
    }
    for source in [roaming, local] {
        if source.try_exists()? {
            checked(source)?;
            if install.canonicalize()?.starts_with(source.canonicalize()?) {
                return Err(Error::other("安装目录不能位于原数据目录内"));
            }
        }
    }
    let stage = install.join(format!(".mono-{:016x}", Uuid::new_v4().as_u128() >> 64));
    if let Err(error) = fs::create_dir(&stage) {
        return if error.kind() == ErrorKind::PermissionDenied {
            Ok(None)
        } else {
            Err(error)
        };
    }
    let result = (|| {
        // The old host holds this file shared for its entire lifetime, including WAL writes.
        let _guard = if roaming.try_exists()? {
            let lock = OpenOptions::new()
                .read(true)
                .write(true)
                .create(true)
                .truncate(false)
                .open(roaming.join("library-host.lock"))?;
            lock.try_lock().map_err(|_| {
                Error::other("请先退出正在使用原曲库的 Mono 桌面版、Web 宿主和命令行服务，再重试。")
            })?;
            Some(lock)
        } else {
            None
        };
        import(&stage, roaming, local)?;
        fs::rename(&stage, &root)
    })();
    if let Err(error) = result {
        // Only remove the private staging tree created by this invocation.
        let _ = fs::remove_dir_all(&stage);
        return Err(error);
    }
    Ok(Some(root))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn stable_development_data_import_preserves_original() {
        let fixture=std::env::temp_dir().join(format!("mono-data-migration-test-{}",Uuid::new_v4()));
        let roaming=fixture.join("old-roaming");let local=fixture.join("old-local");let parent=fixture.join("project-data");
        for dir in [&roaming.join("plugin-packages"),&local.join("mono-cache"),&parent]{fs::create_dir_all(dir).unwrap();}
        let old_db=roaming.join("mono.sqlite");
        let db=rusqlite::Connection::open(&old_db).unwrap();db.execute_batch("CREATE TABLE fixture(value TEXT); INSERT INTO fixture VALUES('preserved')").unwrap();drop(db);
        fs::write(roaming.join("plugin-packages/fixture.mono-plugin"),b"fixture").unwrap();
        fs::write(local.join("mono-cache/entry"),b"cache").unwrap();
        let destination=parent.join("com.local.mono-player");
        assert_eq!(select_root(&destination,&roaming,&local).unwrap(),Some(destination.clone()));
        let copied=rusqlite::Connection::open(destination.join("database/mono.sqlite")).unwrap();
        let value:String=copied.query_row("SELECT value FROM fixture",[],|row|row.get(0)).unwrap();assert_eq!(value,"preserved");drop(copied);
        assert!(old_db.is_file());assert!(roaming.join("plugin-packages/fixture.mono-plugin").is_file());
        assert!(destination.join("plugin-packages/fixture.mono-plugin").is_file());
        assert!(destination.join("cache/mono-cache/entry").is_file());
        assert_eq!(select_root(&destination,&roaming,&local).unwrap(),Some(destination));
        fs::remove_dir_all(fixture).unwrap();
    }
}
