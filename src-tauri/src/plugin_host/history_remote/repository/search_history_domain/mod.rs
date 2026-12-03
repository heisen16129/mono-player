use crate::{models::{plugin_host::{Result,HostError},sqlite_domain::{DomainId,TableId,Owner,OperationDeclaration,OperationMode,DomainOperation,SearchHistoryUpdate}},plugin_host::storage::{domain::{Domains},sqlite::{Adapter,Session,Control}}};

struct Update;
impl DomainOperation for Update {
    type Input=SearchHistoryUpdate;type Output=Vec<String>;
    const DECLARATION:&'static OperationDeclaration=&OperationDeclaration{name:"searchHistory.update",domains:&[DomainId::SearchHistory],reads:&[TableId::SearchHistory],writes:&[TableId::SearchHistory],mode:OperationMode::WriteTransaction};
    fn validate(input:&Self::Input)->Result<()>{
        if matches!(input.action.as_str(),"record"|"remove"|"clear"|"list"){Ok(())}else{Err(HostError::invalid("Unknown search history action"))}
    }
}
impl Adapter for Update {
    fn execute(session:&Session<'_>,input:SearchHistoryUpdate)->Result<Vec<String>>{
        match input.action.as_str(){
            "record"=>if let Some(keyword)=crate::plugin_host::history_remote::repository::search_history::valid_keyword(&input.keyword){
                session.execute("DELETE FROM search_history WHERE keyword=?1",[keyword])?;
                session.execute("INSERT INTO search_history(keyword) VALUES(?1)",[keyword])?;
            },
            "remove"=>{session.execute("DELETE FROM search_history WHERE keyword=?1",[input.keyword.trim()])?;},
            "clear"=>{session.execute("DELETE FROM search_history",[])?;},
            "list"=>{},_=>unreachable!("validated action"),
        }
        session.execute("DELETE FROM search_history WHERE id NOT IN(SELECT id FROM search_history ORDER BY id DESC LIMIT ?1)",[input.limit.clamp(1,25)])?;
        session.query("SELECT keyword FROM search_history ORDER BY id DESC",[],|row|row.get(0))
    }
}
pub(crate) fn update(engine:&Domains,input:SearchHistoryUpdate,control:&Control)->Result<Vec<String>>{engine.run::<Update>(Owner::Host,input,control)}


