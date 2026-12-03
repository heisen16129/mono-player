use crate::{plugin_host::library_remote::repository::library_domain::{self,List},models::plugin_host::{Result,Request,HostError,ErrorCode},plugin_host::storage::{domain::{Domains},sqlite::{Control}}};
use serde_json::Value;

#[derive(serde::Deserialize)]
#[serde(deny_unknown_fields)]
struct Query {query:String}
pub(crate) fn accepts(method:&str)->bool{matches!(method,"library.list"|"library.latest"|"library.recent"|"library.search"|"library.statistics")}
pub(crate) fn read(engine:&Domains,request:&Request,control:&Control)->Result<Value>{
    use crate::models::{storage_memory::MemorySlot,sqlite_domain::Owner};
    let slot=match request.method.as_str(){
        "library.list"=>MemorySlot::Tracks,"library.latest"=>MemorySlot::Latest,"library.recent"=>MemorySlot::Recent,
        "library.search"=>MemorySlot::Search,"library.statistics"=>MemorySlot::Statistics,
        _=>return Err(HostError::new(ErrorCode::NotFound,"Unknown native library read")),
    };
    engine.cached(Owner::Library,slot,request.params.clone(),control,||read_uncached(engine,request,control))
}
fn read_uncached(engine:&Domains,request:&Request,control:&Control)->Result<Value>{
    let value=match request.method.as_str(){
        "library.list"|"library.latest"|"library.recent"=>{
            if !request.params.as_object().is_some_and(|params|params.is_empty()){return Err(HostError::invalid("Core library reads accept an empty object"));}
            let list=match request.method.as_str(){"library.list"=>List::All,"library.latest"=>List::Latest,_=>List::Recent};
            serde_json::to_value(library_domain::read(engine,list,control)?)
        },
        "library.search"=>{
            let input:Query=serde_json::from_value(request.params.clone()).map_err(|_|HostError::invalid("Invalid core library parameters"))?;
            serde_json::to_value(library_domain::search(engine,input.query,control)?)
        },
        "library.statistics"=>{
            let input=serde_json::from_value(request.params.clone()).map_err(|_|HostError::invalid("Invalid core library parameters"))?;
            serde_json::to_value(library_domain::statistics(engine,input,control)?)
        },
        _=>return Err(HostError::new(ErrorCode::NotFound,"Unknown native library read")),
    };
    value.map_err(|_|HostError::new(ErrorCode::Internal,"Library serialization failed"))
}


