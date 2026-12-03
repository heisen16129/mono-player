use super::{ReadTracks,List};
use crate::plugin_host::library_remote::models::collections::LibrarySearchResult;
use crate::plugin_host::library_remote::models::collections::LibraryStatistics;
use crate::models::plugin_host::Result;
use crate::models::plugin_host::HostError;
use crate::models::plugin_host::ErrorCode;
use crate::models::sqlite_domain::DomainOperation;
use crate::models::sqlite_domain::OperationDeclaration;
use crate::models::sqlite_domain::OperationMode;
use crate::models::sqlite_domain::DomainId;
use crate::models::sqlite_domain::TableId;
use crate::models::sqlite_domain::Owner;
use crate::models::sqlite_domain::LibraryStatisticsQuery;
use crate::plugin_host::storage::domain::Domains;
use crate::plugin_host::storage::sqlite::Adapter;
use crate::plugin_host::storage::sqlite::Session;
use crate::plugin_host::storage::sqlite::Control;

struct Search;
impl DomainOperation for Search {
    type Input=String;type Output=LibrarySearchResult;
    const DECLARATION:&'static OperationDeclaration=&OperationDeclaration{name:"library.search",domains:&[DomainId::Library],reads:&[TableId::Tracks],writes:&[],mode:OperationMode::ReadOnly};
    fn validate(_: &String)->Result<()>{Ok(())}
}
impl Adapter for Search {
    fn execute(session:&Session<'_>,query:String)->Result<LibrarySearchResult>{
        Ok(crate::plugin_host::library_remote::repository::library_search::from_lists(ReadTracks::execute(session,List::All)?,ReadTracks::execute(session,List::Latest)?,ReadTracks::execute(session,List::Recent)?,&query))
    }
}
struct Statistics;
impl DomainOperation for Statistics {
    type Input=LibraryStatisticsQuery;type Output=LibraryStatistics;
    const DECLARATION:&'static OperationDeclaration=&OperationDeclaration{name:"library.statistics",domains:&[DomainId::Library],reads:&[TableId::Tracks],writes:&[],mode:OperationMode::ReadOnly};
    fn validate(_: &Self::Input)->Result<()>{Ok(())}
}
impl Adapter for Statistics {
    fn execute(session:&Session<'_>,input:LibraryStatisticsQuery)->Result<LibraryStatistics>{
        crate::plugin_host::library_remote::repository::library_statistics::build(ReadTracks::execute(session,List::All)?,&input.directories,&input.query,&input.unknown_artist,|json|{
            session.query(crate::plugin_host::library_remote::repository::library_queries::ARTIST_ORDER,[json],|row|Ok((row.get(0)?,row.get(1)?))).map_err(|error|error.to_string())
        }).map_err(|error|HostError::new(ErrorCode::Internal,error))
    }
}
pub(crate) fn search(engine:&Domains,query:String,control:&Control)->Result<LibrarySearchResult>{engine.run::<Search>(Owner::Library,query,control)}
pub(crate) fn statistics(engine:&Domains,input:LibraryStatisticsQuery,control:&Control)->Result<LibraryStatistics>{engine.run::<Statistics>(Owner::Library,input,control)}
