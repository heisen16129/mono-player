use crate::{location::Result, ipc::RemoteClient};
use mono_ipc_protocol::{ErrorCode,RemoteError};
use serde_json::{json, Value};

pub(super) fn current(app:&RemoteClient<'_>)->Result<Value> {
    let current=app.call("mono.playback-host-service","readCurrent",json!({}))?;
    if current.is_null() { return Ok(json!({"source":null,"position":0,"lines":[]})); }
    let track=&current["track"];
    let mut bundle=track["lyrics"].clone();
    const LOCAL:&str="mono.local-lyrics-host-service";
    if bundle["lyrics"].as_array().is_none_or(Vec::is_empty) {
        if let (Some(provider),Some(id))=(track["sourceProviderId"].as_str(),track["sourceId"].as_str()) {
            bundle=match app.call("mono.music-source-host-service","resolveLyrics",json!({
                "sourceId":provider,"trackId":id,"sourceRaw":track["sourceRaw"],
                "playbackGuard":{"providerId":provider,"sourceId":id}
            })) {
                Ok(value)=>value,
                Err(error) if error.downcast_ref::<RemoteError>().is_some_and(|error|error.code==ErrorCode::NotFound)=>Value::Null,
                Err(error)=>return Err(error),
            };
            if let Some(encoded)=bundle.as_str(){bundle=serde_json::from_str(encoded)?;}
        } else if let Some(path)=track["path"].as_str().filter(|path|std::path::Path::new(path).is_absolute()) {
            bundle=app.call(LOCAL,"resolve",json!({"track":{"path":path,"title":track["title"].as_str().unwrap_or(""),"artist":track["artist"]}}))?;
        }
    }
    let default=bundle["defaultFormat"].as_str();
    let variant=bundle["lyrics"].as_array().into_iter().flatten()
        .filter(|variant|variant["content"].as_str().is_some_and(|content|!content.trim().is_empty()))
        .min_by_key(|variant|default.is_some()&&variant["format"].as_str()!=default);
    let lines=if let Some(variant)=variant {
        app.call(LOCAL,"parseLyrics",json!({"content":variant["content"],"format":variant["format"]}))?
    } else {json!([])};
    Ok(json!({"source":current["source"],"position":current["position"],"title":track["title"],"lines":lines}))
}
