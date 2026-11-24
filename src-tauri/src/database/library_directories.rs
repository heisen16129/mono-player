use rusqlite::Connection;


pub(crate) fn init_table(db: &Connection) -> rusqlite::Result<()> {
    db.execute_batch("CREATE TABLE IF NOT EXISTS library_directories (id INTEGER PRIMARY KEY CHECK(id=1), paths_json TEXT NOT NULL);")
}






