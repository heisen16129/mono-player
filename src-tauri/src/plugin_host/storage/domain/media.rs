//! Host-only ownership records. Files and leases remain outside SQLite transactions.
use crate::{models::{plugin_host::{Result},sqlite_domain::{DomainId,TableId,Owner,OperationDeclaration,OperationMode,DomainOperation,MediaIntent}},plugin_host::storage::{domain::{Domains},sqlite::{Adapter,Session,Control}}};
use rusqlite::params;
struct Forget;
impl DomainOperation for Forget{
    type Input=(String,String);type Output=();
    const DECLARATION:&'static OperationDeclaration=&OperationDeclaration{name:"media.forget",domains:&[DomainId::MediaRecovery],reads:&[TableId::Media],writes:&[TableId::Media],mode:OperationMode::WriteTransaction};
    fn validate(_: &Self::Input)->Result<()>{Ok(())}
}
impl Adapter for Forget{fn execute(session:&Session<'_>,(id,nonce):Self::Input)->Result<()>{session.execute("DELETE FROM plugin_host_media WHERE id=?1 AND nonce=?2",params![id,nonce])?;Ok(())}}
struct List;
impl DomainOperation for List{
    type Input=();type Output=Vec<MediaIntent>;
    const DECLARATION:&'static OperationDeclaration=&OperationDeclaration{name:"media.listIntents",domains:&[DomainId::MediaRecovery],reads:&[TableId::Media],writes:&[],mode:OperationMode::ReadOnly};
    fn validate(_: &())->Result<()>{Ok(())}
}
impl Adapter for List{
    fn execute(session:&Session<'_>,_:())->Result<Self::Output>{session.query("SELECT id,parent,nonce,download FROM plugin_host_media",[],|row|Ok(MediaIntent{id:row.get(0)?,parent:row.get(1)?,nonce:row.get(2)?,download:row.get(3)?}))}
}
pub(crate) fn forget(engine:&Domains,id:&str,nonce:&str,control:&Control)->Result<()>{engine.run::<Forget>(Owner::Host,(id.into(),nonce.into()),control)}
pub(crate) fn list(engine:&Domains,control:&Control)->Result<Vec<MediaIntent>>{engine.run::<List>(Owner::Host,(),control)}

