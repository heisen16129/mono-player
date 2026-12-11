use super::*;
use crate::models::sqlite_domain::ScannedTrack;
use crate::plugin_host::requests::Deadline;
use rusqlite::{params, Connection};
use serde_json::json;
use std::{path::Path, time::Duration};

fn track(root: &Path, filename: &str, title: &str, fingerprint: &str) -> ScannedTrack {
    ScannedTrack {
        track: serde_json::from_value(json!({
            "id": 0, "path": root.join(filename), "title": title, "duration": 3
        })).unwrap(),
        fingerprint: Some(fingerprint.into()),
    }
}

#[test]
fn thumbnail_repair_respects_track_identity_and_concurrent_edits() {
    use super::super::{change_track, TrackChange, TrackIdentity};
    let root = std::env::temp_dir().join(format!("mono-artwork-{}", uuid::Uuid::new_v4()));
    std::fs::create_dir_all(&root).unwrap();
    let db = Connection::open(root.join("mono.sqlite")).unwrap();
    crate::database::init_database(&db).unwrap();
    db.execute("INSERT INTO tracks(id,path,title,duration,artwork,updated_at) VALUES(7,'a','A',1,'old','original')", []).unwrap();
    let engine = Domains::open(&root).unwrap();
    let control = Control::new(Deadline::after(Duration::from_secs(20)));
    let repair = |id, path: &str| change_track(&engine, TrackChange::RepairThumbnail {
        identity: TrackIdentity { id, path: path.into() }, previous: "old".into(), artwork: "new".into(),
    }, &control).unwrap();
    assert_eq!(repair(8, "a"), 0);
    assert_eq!(repair(7, "b"), 0);
    assert_eq!(repair(7, "a"), 1);
    db.execute("UPDATE tracks SET artwork='custom' WHERE artwork='new'", []).unwrap();
    assert_eq!(repair(7, "a"), 0);
    assert_eq!(db.query_row("SELECT artwork,updated_at FROM tracks", [],
        |row| Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?))).unwrap(),
        ("custom".into(), "original".into()));
    drop(db);
    engine.close(&control).unwrap();
    drop(engine);
    std::fs::remove_dir_all(root).unwrap();
}

#[test]
fn scan_batches_migrate_preserve_ids_and_roll_back() {
    let root = std::env::temp_dir().join(format!("mono-scan-batch-{}", uuid::Uuid::new_v4()));
    std::fs::create_dir_all(&root).unwrap();
    let db_path = root.join("mono.sqlite");
    let db = Connection::open(&db_path).unwrap();
    crate::database::init_database(&db).unwrap();
    db.execute_batch("ALTER TABLE tracks DROP COLUMN scan_fingerprint").unwrap();
    db.execute_batch("ALTER TABLE tracks ADD COLUMN scan_file_stamp TEXT").unwrap();
    let directory = normalized_music_dir(&root);
    for (filename, title) in [("keep.flac", "Keep"), ("remove.flac", "Remove")] {
        db.execute("INSERT INTO tracks(path,title,duration,music_dir,updated_at) VALUES(?1,?2,3,?3,'original')",
            params![root.join(filename).to_string_lossy(), title, directory]).unwrap();
    }
    db.execute_batch("CREATE TRIGGER reject_bad_scan BEFORE INSERT ON tracks WHEN NEW.title='invalid'
        BEGIN SELECT RAISE(ABORT, 'invalid scan fixture'); END;").unwrap();
    drop(db);

    let engine = Domains::open(&root).unwrap();
    let control = Control::new(Deadline::after(Duration::from_secs(20)));
    let commit = |tracks| commit_scan(&engine, ScanCommit {
        root: root.clone(), scan_id: "test".into(), tracks,
    }, &control);
    let changes = commit(vec![
        track(&root, "keep.flac", "Keep", "keep-v1"),
        track(&root, "remove.flac", "Remove", "remove-v1"),
    ]).unwrap();
    assert!(!changes.changed());

    let db = Connection::open(&db_path).unwrap();
    assert!(db.prepare("SELECT scan_file_stamp FROM tracks").is_err());
    let kept = db.query_row("SELECT id,updated_at,scan_fingerprint FROM tracks WHERE title='Keep'", [],
        |row| Ok((row.get::<_, i64>(0)?, row.get::<_, String>(1)?, row.get::<_, String>(2)?))).unwrap();
    assert_eq!(kept, (1, "original".into(), "keep-v1".into()));
    let changes = commit(vec![
        track(&root, "keep.flac", "Keep", "keep-v2"),
        track(&root, "new.flac", "New", "new-v1"),
        track(&root, "NEW.flac", "Duplicate", "duplicate"),
    ]).unwrap();
    assert_eq!((changes.added, changes.updated, changes.removed.len()), (1, 1, 1));
    assert!(changes.removed[0].ends_with("remove.flac"));
    let saved = super::super::read(&engine, super::super::List::All, &control).unwrap();
    let keep = saved.iter().find(|track| track.title == "Keep").unwrap();
    assert_eq!(keep.id, 1);
    assert!(serde_json::to_value(keep).unwrap().get("scanFingerprint").is_none());
    assert!(!commit(vec![
        track(&root, "keep.flac", "Keep", "keep-v2"),
        track(&root, "new.flac", "New", "new-v1"),
    ]).unwrap().changed());

    let mut batch: Vec<_> = (0..180).map(|index| {
        track(&root, &format!("batch-{index}.flac"), "Batch", "batch")
    }).collect();
    batch.push(track(&root, "bad.flac", "invalid", "bad"));
    assert!(commit(batch).is_err());
    let count: i64 = db.query_row("SELECT count(*) FROM tracks", [], |row| row.get(0)).unwrap();
    assert_eq!(count, 2);

    drop(db);
    engine.close(&control).unwrap();
    drop(engine);
    std::fs::remove_dir_all(&root).unwrap();
}
