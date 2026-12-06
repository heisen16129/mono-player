use rusqlite::Connection;

pub(crate) fn initialize(db: &Connection) -> rusqlite::Result<()> {
    db.execute(
        "CREATE TABLE IF NOT EXISTS tracks (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            path TEXT NOT NULL UNIQUE,  
            title TEXT NOT NULL,
            artist TEXT,
            album TEXT,
            duration INTEGER,
            updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
            added_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
            scan_id TEXT,
            music_dir TEXT,
            is_missing INTEGER NOT NULL DEFAULT 0,
            artwork TEXT,
            last_played_at INTEGER,
            scan_fingerprint TEXT
        )",
        [],
    )?; //閸掓稑缂?tracks 鐞??  ? 閺冭绱濈€瑰啰娈戦柅鏄忕帆缁涘鐜禍搴濅簰娑?match 鐞涖劏鎻蹇ョ窗
    let mut columns = db.prepare("PRAGMA table_info(tracks)")?;
    let columns = columns.query_map([], |row| row.get::<_, String>(1))?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    if !columns.iter().any(|column| column == "scan_fingerprint") {
        db.execute("ALTER TABLE tracks ADD COLUMN scan_fingerprint TEXT", [])?;
    }
    if columns.iter().any(|column| column == "scan_file_stamp") {
        db.execute("ALTER TABLE tracks DROP COLUMN scan_file_stamp", [])?;
    }
    db.prepare("SELECT id,path,title,artist,album,duration,updated_at,added_at,scan_id,music_dir,artwork,last_played_at,scan_fingerprint FROM tracks LIMIT 0")?;
    db.execute_batch("CREATE INDEX IF NOT EXISTS tracks_last_played ON tracks(last_played_at DESC, id DESC);")?;
    Ok(())
}
