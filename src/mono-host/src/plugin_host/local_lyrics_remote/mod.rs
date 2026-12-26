//! Explicit Remote surface for the compiled local lyrics service.
pub mod operations;
pub mod lyrics;
use super::{gateway::Binding,lifecycle::Lifecycle,remote::{native::Methods,registry::{Policies,Registry}}};
use crate::models::plugin_host::Result;
use serde_json::Value;
pub use super::remote::builtin::Backend;
pub const SERVICE:&str="mono.local-lyrics-host-service";
const MANIFEST:&[u8]=include_bytes!("package.json");
pub const METHODS:&[(&str,&str,&str)]=&[
    ("parseLyrics","lyrics.parse","lyrics.local.read"),
    ("resolve","lyrics.local.resolve","lyrics.local.read"),
];
fn contract()->Value{serde_json::from_slice(include_bytes!("../../../contracts/src/local-lyrics-remote.json")).expect("compiled local lyrics contract")}
fn policies()->Policies{[(SERVICE.into(),METHODS.iter().map(|(name,_,permission)|((*name).into(),vec!["services.call".into(),(*permission).into()])).collect())].into()}
pub fn mount(db:&impl crate::plugin_host::repository::Catalog,life:&mut Lifecycle,registry:&mut Registry,methods:Methods)->Result<Binding>{
    super::remote::builtin::mount(db,life,registry,MANIFEST,&serde_json::json!([contract()]),&policies(),&Policies::new(),methods)
}
pub fn implementations(app:&crate::context::HostContext,backend:Backend)->Methods{
    [(SERVICE.into(),METHODS.iter().map(|(name,business,_)|{
        let app=app.clone();let business=*business;
        let method:super::remote::native::Method=std::sync::Arc::new(move|params,context|{
            context.check()?;
            let request=crate::models::plugin_host::Request{api_version:2,request_id:uuid::Uuid::new_v4().to_string(),method:business.into(),params};
            let value=backend(&app,&request,context)?;
            Ok(value)
        });((*name).into(),method)
    }).collect())].into()
}

