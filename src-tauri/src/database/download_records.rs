
use rusqlite::Connection;

pub(crate) fn init_table(db: &Connection) -> rusqlite::Result<()> {
    db.execute_batch("CREATE TABLE IF NOT EXISTS download_records (
        id TEXT PRIMARY KEY, run_id TEXT UNIQUE, created_at INTEGER NOT NULL, payload TEXT NOT NULL
    );")
}






// Fixture cleanup only; production deletion uses the checked downloads domain.



