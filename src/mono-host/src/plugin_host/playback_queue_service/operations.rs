use super::{mutations, read};
use crate::{
    models::plugin_host::{Request, Result},
    plugin_host::{playback_remote::operations::playback_transport, remote::native::CallContext},
};
use serde_json::Value;

pub(super) fn dispatch(
    app: &crate::context::HostContext,
    request: &Request,
    context: &CallContext<'_>,
) -> Result<Value> {
    context.check()?;
    let result = match request.method.as_str() {
        "playback.queue.read" => read::dispatch(app, request, context),
        "playback.play" | "playback.start" | "playback.index" | "playback.next" | "playback.next.random" | "playback.previous" => {
            playback_transport::dispatch(app, request, context)
        }
        _ => mutations::dispatch(app, request, context),
    };
    context.check()?;
    let mut snapshot = result?;
    use crate::plugin_host::artwork::list_artwork;
    if let Some(tracks) = snapshot.get_mut("tracks") {
        if list_artwork::uses_originals(app) { list_artwork::use_originals(tracks); }
        else { list_artwork::use_thumbnails(tracks); }
    }
    Ok(snapshot)
}
