use crate::{models::plugin_host::Result,plugin_host::{storage::sqlite::Session,repository::{self,Package}}};
pub(super) fn get(session:&Session<'_>,id:&str)->Result<Option<Package>>{
    let rows=session.query("SELECT manifest,revision,trust,desired,data_version,grants FROM plugin_host_packages WHERE id=?1",[id],|row|Ok((row.get(0)?,row.get(1)?,row.get(2)?,row.get(3)?,row.get(4)?,row.get(5)?)))?;
    rows.into_iter().next().map(repository::package::decode).transpose()
}
