use rusqlite::Connection;

pub(crate) fn init_table(db: &Connection) -> rusqlite::Result<()> {
    db.execute_batch(
        "CREATE TABLE IF NOT EXISTS search_history (
        id INTEGER PRIMARY KEY AUTOINCREMENT, keyword TEXT NOT NULL UNIQUE
    );",
    )
}

pub(super) fn valid_keyword(keyword: &str) -> Option<&str> {
    let keyword = keyword.trim();
    (!keyword.is_empty() && !matches!(keyword, "热门歌曲" | "热门歌手")).then_some(keyword)
}




