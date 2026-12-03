use crate::{models::{plugin_host::Result,sqlite_domain::{DomainId,TableId,Owner,OperationDeclaration,OperationMode,DomainOperation}},plugin_host::storage::{domain::{Domains},sqlite::{Adapter,Session,Control}}};

struct Read;
impl DomainOperation for Read {
    type Input=();type Output=Option<String>;
    const DECLARATION:&'static OperationDeclaration=&OperationDeclaration{name:"playback.readSession",domains:&[DomainId::PlaybackSession],reads:&[TableId::PlaybackSession],writes:&[],mode:OperationMode::ReadOnly};
    fn validate(_: &())->Result<()>{Ok(())}
}
impl Adapter for Read {
    fn execute(session:&Session<'_>,_:())->Result<Option<String>>{Ok(session.query("SELECT payload FROM playback_session WHERE id=1",[],|row|row.get(0))?.into_iter().next())}
}
struct Save;
impl DomainOperation for Save {
    type Input=String;type Output=bool;
    const DECLARATION:&'static OperationDeclaration=&OperationDeclaration{name:"playback.saveSession",domains:&[DomainId::PlaybackSession],reads:&[TableId::PlaybackSession],writes:&[TableId::PlaybackSession],mode:OperationMode::WriteTransaction};
    fn validate(_: &String)->Result<()>{Ok(())}
}
impl Adapter for Save {
    fn execute(session:&Session<'_>,payload:String)->Result<bool>{
        session.execute("INSERT INTO playback_session(id,payload) VALUES(1,?1) ON CONFLICT(id) DO UPDATE SET payload=excluded.payload WHERE playback_session.payload!=excluded.payload",[payload]).map(|count|count>0)
    }
}
pub(crate) fn read(engine:&Domains,control:&Control)->Result<Option<String>>{engine.run::<Read>(Owner::Playback,(),control)}
pub(crate) fn save(engine:&Domains,payload:String,control:&Control)->Result<bool>{engine.run::<Save>(Owner::Playback,payload,control)}



