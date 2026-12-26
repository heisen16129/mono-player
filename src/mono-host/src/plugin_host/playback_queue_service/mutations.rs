use crate::{
    models::plugin_host::{ErrorCode, HostError, Request, Result},
    plugin_host::playback_remote::player::{queue_commands, QueueTrack},
    plugin_host::{commands::HostState, requests::authorized_all},
};
use serde::Deserialize;
use serde_json::{json, Value};


#[derive(Deserialize)]
#[serde(tag = "method", content = "params", deny_unknown_fields)]
enum Mutation {
    #[serde(rename = "playback.queue.replace")]
    Replace {
        tracks: Vec<QueueTrack>,
        #[serde(rename = "playbackMode")]
        playback_mode: String,
        #[serde(rename = "crossfadePlayback")]
        crossfade_playback: bool,
        #[serde(rename = "crossfadeDurationMs")]
        crossfade_duration_ms: u64,
    },
    #[serde(rename = "playback.queue.next")]
    Next { track: QueueTrack },
    #[serde(rename = "playback.queue.append")]
    Append { track: Option<QueueTrack>, tracks: Option<Vec<QueueTrack>> },
    #[serde(rename = "playback.queue.remove")]
    Remove { source: String },
    #[serde(rename = "playback.queue.positions")]
    Positions { from: Option<usize>, to: Option<usize> },
    #[serde(rename = "playback.queue.mode.toggle")]
    ToggleMode {},
    #[serde(rename = "playback.queue.mode")]
    Mode {
        #[serde(rename = "playbackMode")]
        playback_mode: String,
    },
}

pub(super) fn dispatch(app:&crate::context::HostContext,request:&Request,context:&crate::plugin_host::remote::native::CallContext<'_>)->Result<Value>{
    let binding=&context.access.consumer_binding;
    if request.method == "playback.queue.restore" {
        let options = serde_json::from_value(request.params.clone())
            .map_err(|_| HostError::invalid("Invalid queue restore parameters"))?;
        let host = app.state::<HostState>();
        let permissions = &["playback.read", "playback.queue.write"];
        let version = authorized_all(&host.lifecycle, binding, permissions, || {
            context.check()?;
            crate::plugin_host::playback_remote::player::restore::version(app)
                .map_err(|_| HostError::new(ErrorCode::ServiceUnavailable, "Queue restore failed"))
        })?;
        let prepared = crate::plugin_host::playback_remote::player::restore::prepare(app, options)
            .map_err(|_| HostError::new(ErrorCode::ServiceUnavailable, "Queue restore failed"))?;
        let result = authorized_all(&host.lifecycle, binding, permissions, || {
            context.check()?;
            crate::plugin_host::playback_remote::player::restore::commit(app, prepared, version)
                .and_then(|snapshot| serde_json::to_value(snapshot).map_err(|error| error.to_string().into()))
                .map_err(|error| if error.code()==&ErrorCode::Cancelled{error.into_host()}else{HostError::new(ErrorCode::ServiceUnavailable,"Queue restore failed")})
        });
        if result.is_ok() {crate::plugin_host::playback_remote::player::session::save_logged(app);}
        return result;
    }
    let mutation = parse(request)?;
    let host = app.state::<HostState>();
    authorized_all(
        &host.lifecycle,
        binding,
        &["playback.read", "playback.queue.write"],
        || {
            context.check()?;
            // Queue edits return or publish queue snapshots and require read access.
            let result = match mutation {
                Mutation::Replace { tracks, playback_mode, crossfade_playback, crossfade_duration_ms } =>
                    queue_commands::replace(app, tracks, playback_mode, crossfade_playback, crossfade_duration_ms)
                        .map(|()| Value::Null),
                Mutation::Next { track } => {
                    queue_commands::insert_next(app, track).and_then(|value| {
                        serde_json::to_value(value).map_err(|error| error.to_string())
                    })
                }
                Mutation::Append { track: Some(track), tracks: None } => {
                    queue_commands::append(app, track).and_then(|value| {
                        serde_json::to_value(value).map_err(|error| error.to_string())
                    })
                }
                Mutation::Append { track: None, tracks: Some(tracks) } if (1..=4096).contains(&tracks.len()) =>
                    queue_commands::append_many(app, tracks).map(|count| json!({"appended":count})),
                Mutation::Append { .. } => return Err(HostError::invalid("Provide a track or a nonempty batch of at most 4096 tracks")),
                Mutation::Remove { source } => {
                    queue_commands::remove(app, source).and_then(|value| {
                        serde_json::to_value(value).map_err(|error| error.to_string())
                    })
                }
                Mutation::Positions { from, to } => {
                    if from.is_none() && to.is_some() { return Err(HostError::invalid("A destination requires a source position")); }
                    queue_commands::edit_positions(app, from.map(|from| (from, to)))
                        .and_then(|value| serde_json::to_value(value).map_err(|error| error.to_string()))
                }
                Mutation::ToggleMode {} => queue_commands::toggle_mode(app).map(|_| Value::Null),
                Mutation::Mode { playback_mode } => {
                    queue_commands::set_mode(app, playback_mode).map(|_| Value::Null)
                }
            };
            result.map_err(|message| match message.as_str() {
                "Queue track is not playable." | "Queue source is not playable." | "Cannot remove the current song" | "Queue position was not found" => {
                    HostError::invalid(message)
                }
                _ => HostError::new(ErrorCode::ServiceUnavailable, "Queue update failed"),
            })
        },
    )
}

fn parse(request: &Request) -> Result<Mutation> {
    serde_json::from_value(json!({"method":request.method,"params":request.params}))
        .map_err(|_| HostError::invalid("Invalid queue parameters"))
}


