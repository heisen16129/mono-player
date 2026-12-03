use rusqlite::Connection;
use crate::plugin_host::{library_remote::repository::{library_directories,favorites,playlists},playback_remote::repository::playback_session,history_remote::repository::search_history,downloads_remote::repository::download_records};

pub(crate) fn init_database(db: &Connection) -> rusqlite::Result<()> {
    db.execute_batch("PRAGMA foreign_keys = ON;")?;
    crate::plugin_host::library_remote::repository::schema::initialize(db)?;
    library_directories::init_table(db)?;
    download_records::init_table(db)?;
    search_history::init_table(db)?;
    playback_session::init_table(db)?;
    favorites::init_table(db)?;
    playlists::init_tables(db)?;
    Ok(())
}

