use super::{mutations, read};
use crate::{
    models::plugin_host::{Request, Result},
    plugin_host::{playback_remote::operations::playback_transport, remote::native::CallContext},
};
use serde_json::Value;

pub(super) fn dispatch(
    app: &tauri::AppHandle,
    request: &Request,
    context: &CallContext<'_>,
) -> Result<Value> {
    context.check()?;
    let result = match request.method.as_str() {
        "playback.queue.read" => read::dispatch(app, request, context),
        "playback.start" | "playback.index" | "playback.next" | "playback.previous" => {
            playback_transport::dispatch(app, request, context)
        }
        _ => mutations::dispatch(app, request, context),
    };
    context.check()?;
    result
}
