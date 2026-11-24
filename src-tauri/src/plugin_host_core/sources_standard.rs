use crate::{models::plugin_host::{HostError,Result,music_provider::SearchPage},plugin_host::{commands::HostState,gateway::Binding,remote::sources}};
use serde_json::{json,Value};
pub(super) enum Kind{Music,Lyrics}
pub(super) fn search_kind(state:&HostState,binding:&Binding,provider:&str,keyword:&str,cursor:Option<String>,context:&crate::plugin_host::remote::native::CallContext<'_>,kind:Kind,limit:u32)->Result<(Value,Option<String>)>{
 let params=json!({"keyword":keyword,"cursor":cursor,"limit":limit});let reply=match kind{Kind::Music=>sources::call(state,binding,provider,"search",params,context.deadline,context.ticket)?,Kind::Lyrics=>sources::call_lyrics(state,binding,provider,"search",params,context.deadline,context.ticket)?};
 let page:SearchPage=serde_json::from_value(reply.data.clone()).map_err(|_|HostError::invalid("Invalid standard search page"))?;
 if page.tracks.len()>limit as usize{return Err(HostError::invalid("Source returned more records than requested"));}
 if page.next_cursor.is_some() && page.next_cursor==cursor{return Err(HostError::invalid("Standard provider cursor did not advance"));}
 let next=page.next_cursor;let tracks:Vec<_>=page.tracks.into_iter().zip(reply.data["tracks"].as_array().unwrap()).map(|(track, original)|json!({"id":track.id,"providerId":provider,"providerName":reply.name,"title":track.title,"artist":track.artists,"album":track.album,"duration":track.duration,"artwork":track.artwork,"sourceRaw":reply.origin.stamp(Some(&json!({"detail":track.detail,"track":original})))})).collect();Ok((json!({"tracks":tracks,"isEnd":next.is_none()}),next))
}
pub(super) fn qualities(state:&HostState,binding:&Binding,provider:&str,track:&str,raw:Option<&Value>,context:&crate::plugin_host::remote::native::CallContext<'_>)->Result<Value>{let reply=sources::call(state,binding,provider,"qualities",sources::track_params(track,raw,None,false),context.deadline,context.ticket)?;Ok(json!({"qualities":reply.data["options"],"defaultQuality":reply.data["defaultQuality"]}))}
