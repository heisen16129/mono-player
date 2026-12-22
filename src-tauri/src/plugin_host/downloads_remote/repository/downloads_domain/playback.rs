use super::{records, DownloadRecord};
use crate::{
    models::{plugin_host::Result, sqlite_domain::{DomainId, DomainOperation, OperationDeclaration, OperationMode, Owner, TableId}},
    plugin_host::storage::{domain::Domains, sqlite::{Adapter, Control, Session}},
};

const READ: OperationDeclaration = OperationDeclaration {
    name: "downloads.playbackTracks",
    domains: &[DomainId::Downloads],
    reads: &[TableId::DownloadRecords],
    writes: &[],
    mode: OperationMode::ReadOnly,
};

struct Completed;
impl DomainOperation for Completed {
    type Input = ();
    type Output = Vec<DownloadRecord>;
    const DECLARATION: &'static OperationDeclaration = &READ;
    fn validate(_: &()) -> Result<()> { Ok(()) }
}
impl Adapter for Completed {
    fn execute(session: &Session<'_>, _: ()) -> Result<Vec<DownloadRecord>> {
        records::list(session, Some("downloaded"))
    }
}

struct Count;
impl DomainOperation for Count {
    type Input = String;
    type Output = usize;
    const DECLARATION: &'static OperationDeclaration = &READ;
    fn validate(_: &String) -> Result<()> { Ok(()) }
}
impl Adapter for Count {
    fn execute(session: &Session<'_>, query: String) -> Result<usize> {
        session.one(
            "SELECT COUNT(*) FROM download_records
             WHERE json_extract(payload, '$.status') = 'downloaded'
               AND trim(json_extract(payload, '$.filePath')) <> ''
               AND (?1 = '' OR mono_matches_saved_track(payload, ?1))",
            [query],
            |row| row.get(0),
        )
    }
}

pub(crate) fn completed(engine: &Domains, control: &Control) -> Result<Vec<DownloadRecord>> {
    engine.run::<Completed>(Owner::Downloads, (), control)
}

pub(crate) fn count(engine: &Domains, query: String, control: &Control) -> Result<usize> {
    engine.run::<Count>(Owner::Downloads, query, control)
}
