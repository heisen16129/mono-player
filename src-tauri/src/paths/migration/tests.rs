use super::*;

struct Fixture {
    root: PathBuf,
    install: PathBuf,
    roaming: PathBuf,
    local: PathBuf,
}

impl Fixture {
    fn new() -> Self {
        let root = std::env::temp_dir().join(format!("mp-{:012x}", Uuid::new_v4().as_u128() >> 80));
        let install = root.join("app");
        fs::create_dir(&root).unwrap();
        fs::create_dir(&install).unwrap();
        Self {
            install,
            roaming: root.join("roaming"),
            local: root.join("local"),
            root,
        }
    }

    fn select(&self) -> io::Result<Option<PathBuf>> {
        select(&self.install, &self.roaming, &self.local)
    }
}

impl Drop for Fixture {
    fn drop(&mut self) {
        fs::remove_dir_all(&self.root).unwrap();
    }
}

#[test]
fn clean_install_and_relocation_use_the_existing_portable_data() {
    let f = Fixture::new();
    let root = f.select().unwrap().unwrap();
    assert_eq!(root, f.install.join("data"));
    assert!(root.join("webview").is_dir());
    assert!(!f.roaming.exists() && !f.local.exists());
    fs::write(root.join("cli-profile"), "first").unwrap();
    let moved = f.root.join("moved");
    fs::rename(&f.install, &moved).unwrap();
    let next = select(&moved, &f.roaming, &f.local).unwrap().unwrap();
    assert_eq!(
        fs::read_to_string(next.join("cli-profile")).unwrap(),
        "first"
    );
}

#[test]
fn missing_cache_is_rebuilt_but_missing_database_directory_blocks_startup() {
    let f = Fixture::new();
    let root = f.select().unwrap().unwrap();
    fs::remove_dir(root.join("cache")).unwrap();
    fs::remove_dir(root.join("webview")).unwrap();
    assert_eq!(f.select().unwrap().unwrap(), root);
    assert!(root.join("cache").is_dir() && root.join("webview").is_dir());
    fs::remove_dir(root.join("database")).unwrap();
    assert!(f.select().is_err());
    assert!(!f.roaming.exists());
}

#[test]
fn migration_preserves_wal_profiles_cache_and_originals_only_once() {
    let f = Fixture::new();
    fs::create_dir_all(f.roaming.join("profiles")).unwrap();
    fs::create_dir_all(f.local.join("mono-cache")).unwrap();
    fs::write(f.roaming.join("profiles/all"), "old").unwrap();
    fs::write(f.local.join("mono-cache/cover"), "image").unwrap();
    fs::write(f.roaming.join("mcp-bridge.json"), "ephemeral").unwrap();
    let db = rusqlite::Connection::open(f.roaming.join("mono.sqlite")).unwrap();
    db.execute_batch("PRAGMA journal_mode=WAL; CREATE TABLE tracks(id INTEGER); INSERT INTO tracks VALUES (814);").unwrap();
    let root = f.select().unwrap().unwrap();
    let copy = rusqlite::Connection::open(root.join("database/mono.sqlite")).unwrap();
    let count: i32 = copy
        .query_row("SELECT id FROM tracks", [], |r| r.get(0))
        .unwrap();
    assert_eq!(count, 814);
    assert_eq!(
        fs::read_to_string(root.join("cache/mono-cache/cover")).unwrap(),
        "image"
    );
    assert!(!root.join("mcp-bridge.json").exists());
    assert_eq!(
        fs::read_to_string(root.join("profiles/all")).unwrap(),
        "old"
    );
    fs::write(root.join("profiles/all"), "new").unwrap();
    assert_eq!(f.select().unwrap().unwrap(), root);
    assert_eq!(
        fs::read_to_string(root.join("profiles/all")).unwrap(),
        "new"
    );
    assert_eq!(
        fs::read_to_string(f.roaming.join("profiles/all")).unwrap(),
        "old"
    );
}

#[test]
fn locked_or_corrupt_library_is_never_published() {
    let f = Fixture::new();
    fs::create_dir(&f.roaming).unwrap();
    let lock = File::create_new(f.roaming.join("library-host.lock")).unwrap();
    lock.try_lock_shared().unwrap();
    assert!(f.select().is_err());
    drop(lock);
    fs::write(f.roaming.join("mono.sqlite"), "invalid sqlite database").unwrap();
    assert!(f.select().is_err());
    assert_eq!(fs::read_dir(&f.install).unwrap().count(), 0);
    assert!(f.roaming.join("mono.sqlite").is_file());
}

#[test]
fn foreign_data_is_never_adopted_or_deleted() {
    let f = Fixture::new();
    let root = f.install.join("data");
    fs::create_dir(&root).unwrap();
    fs::write(root.join("user.txt"), "untouched").unwrap();
    assert!(f.select().unwrap().is_none());
    assert!(!root.join(MARKER).exists());
    assert_eq!(
        fs::read_to_string(root.join("user.txt")).unwrap(),
        "untouched"
    );
}
