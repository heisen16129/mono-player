use crate::models::Track;
use std::{collections::HashMap,path::{Path,PathBuf},sync::{Mutex,OnceLock},time::SystemTime};
#[derive(Clone,PartialEq)]
struct Signature {size:u64,modified:SystemTime}
static CACHE:OnceLock<Mutex<HashMap<PathBuf,(Signature,Track)>>> = OnceLock::new();
pub(super) fn read(path:&Path)->Track {
 let signature=std::fs::metadata(path).ok().and_then(|meta|Some(Signature{size:meta.len(),modified:meta.modified().ok()?}));
 let cache=CACHE.get_or_init(Default::default);
 if let Some(signature)=&signature {
  if let Ok(cache)=cache.lock(){if let Some((previous,track))=cache.get(path){if previous==signature{return track.clone();}}}
 }
 let track=super::read_track_metadata(path).unwrap_or_else(|_|super::fallback_track_metadata(path));
 if let Some(signature)=signature {if let Ok(mut cache)=cache.lock(){cache.insert(path.into(),(signature,track.clone()));}}
 track
}
pub(super) fn prune(root:&Path,paths:&std::collections::HashSet<PathBuf>){
 if let Some(cache)=CACHE.get(){if let Ok(mut cache)=cache.lock(){cache.retain(|path,_|!path.starts_with(root)||paths.contains(path));}}
}
