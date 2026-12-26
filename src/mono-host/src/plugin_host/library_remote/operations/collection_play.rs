use crate::{
    models::{plugin_host::{time::MediaSeconds, ErrorCode, HostError, Request, Result}, Track},
    plugin_host::{
        commands::HostState,
        gateway::{library_permissions, Binding},
        library_remote::repository::{collection_count, collections_domain, library_domain::{self, GroupQuery, List}, library_search},
        playback_remote::{behavior, operations::playback_transport, player::{
            self, model_track_to_queue_track, queue_commands,
            queue_source::{CollectionGuard, QueueOrigin, QueueSource},
            transport::Operation,
            QueueTrack,
        }},
        remote::native::CallContext,
        requests::{authorized_all, Deadline},
        storage::{domain::Domains, sqlite::Control},
    },
};
use serde_json::{json, Value};
use crate::context::HostContext as AppHandle;

#[derive(serde::Deserialize)]
#[serde(deny_unknown_fields)]
struct PlayCollection {
    source: Option<QueueSource>,
    track: Option<QueueTrack>,
    #[serde(default)]
    query: String,
}

fn playback_error(message: String) -> HostError {
    HostError::new(ErrorCode::ServiceUnavailable, message)
}

fn load_tracks(engine: &Domains, origin: &QueueOrigin, control: &Control) -> Result<Vec<QueueTrack>> {
    let mut tracks: Vec<Track> = match &origin.source {
        QueueSource::All => library_domain::read(engine, List::All, control)?,
        QueueSource::Latest => library_domain::read(engine, List::Latest, control)?,
        QueueSource::Recent => library_domain::read(engine, List::Recent, control)?,
        QueueSource::Album { name } => library_domain::group_tracks(engine, GroupQuery::parse(
            "library.listAlbumTracks", &json!({ "name": name }),
        )?, control)?,
        QueueSource::Artist { name } => library_domain::group_tracks(engine, GroupQuery::parse(
            "library.listArtistTracks", &json!({ "name": name }),
        )?, control)?,
        QueueSource::Folder { path } => library_domain::group_tracks(engine, GroupQuery::parse(
            "library.listFolderTracks", &json!({ "path": path }),
        )?, control)?,
        QueueSource::Favorites => {
            let mut response = collections_domain::read(engine, true, control)?;
            let items = response["items"].as_array_mut().ok_or_else(invalid_tracks)?;
            items.iter_mut().map(|item| serde_json::from_value(item["track"].take()).map_err(|_| invalid_tracks())).collect::<Result<_>>()?
        }
        QueueSource::Playlist { id } => {
            let mut response = collections_domain::read_playlist(engine, Some(id.clone()), control)?;
            if response.is_null() {
                return Err(HostError::new(ErrorCode::NotFound, "Playlist not found"));
            }
            serde_json::from_value(response["tracks"].take()).map_err(|_| invalid_tracks())?
        }
        QueueSource::Downloads => crate::plugin_host::downloads_remote::operations::downloads_play::tracks(engine, control)?,
        QueueSource::OnlineSearch { .. } => return Err(HostError::invalid("Invalid library playback source")),
    };
    tracks.retain(|track| library_search::matches_query(track, &origin.query));
    Ok(tracks.into_iter().map(model_track_to_queue_track).collect())
}

fn invalid_tracks() -> HostError {
    HostError::new(ErrorCode::ServiceUnavailable, "Collection tracks are unavailable")
}

fn origin(method: &str, source: Option<QueueSource>, query: &str) -> Result<Option<QueueOrigin>> {
    let Some(mut source) = source else { return Ok(None); };
    let valid = match (&source, method) {
        (QueueSource::Favorites, "library.favorites.play") => true,
        (QueueSource::Downloads, "downloads.play") => true,
        (QueueSource::Playlist { id }, "library.playlist.play") => !id.trim().is_empty(),
        (QueueSource::All | QueueSource::Latest | QueueSource::Recent, "library.play") => true,
        (QueueSource::Album { name } | QueueSource::Artist { name: Some(name) }, "library.play") => !name.trim().is_empty(),
        (QueueSource::Artist { name: None }, "library.play") => true,
        (QueueSource::Folder { path }, "library.play") => std::path::Path::new(path).is_absolute(),
        _ => false,
    };
    if !valid { return Err(HostError::invalid("Invalid playback collection source")); }
    match &mut source {
        QueueSource::Album { name } | QueueSource::Artist { name: Some(name) } => {
            *name = name.trim().to_owned();
        }
        _ => {}
    }
    Ok(Some(QueueOrigin { source, query: query.trim().to_lowercase() }))
}

fn replace(
    app: &AppHandle,
    binding: &Binding,
    permissions: &[&str],
    tracks: Vec<QueueTrack>,
    origin: QueueOrigin,
    guard: CollectionGuard,
    selected_source: Option<&str>,
    check: impl FnOnce() -> Result<()>,
) -> Result<()> {
    let tracks = queue_commands::prepare_collection(app, tracks).map_err(playback_error)?;
    let host = app.state::<HostState>();
    let snapshot = authorized_all(&host.lifecycle, binding, permissions, || {
        check()?;
        queue_commands::replace_collection(app, tracks, origin, guard, selected_source).map_err(crate::plugin_host::playback_remote::fault::PlaybackFault::into_host)
    })?;
    queue_commands::publish_collection(app, &snapshot);
    Ok(())
}

fn update_after_play(
    app: &AppHandle,
    binding: &Binding,
    permissions: &[&str],
    deadline: Deadline,
    origin: QueueOrigin,
    guard: CollectionGuard,
    selected_source: &str,
) -> Result<()> {
    let host = app.state::<HostState>();
    authorized_all(&host.lifecycle, binding, permissions, || deadline.check())?;
    let (current_origin, version, _, queued_count) = player::queue_origin_version(app).map_err(playback_error)?;
    if guard.version != Some(version) {
        return Ok(());
    }
    let engine = app.state::<Domains>();
    let control = Control::new(deadline);
    if current_origin.as_ref() == Some(&origin) && collection_count::count(&engine, &origin, &control)? == queued_count {
        return Ok(());
    }
    let tracks = load_tracks(&engine, &origin, &control)?;
    replace(app, binding, permissions, tracks, origin, guard, Some(selected_source), || deadline.check())
}

pub(super) fn dispatch(app: &AppHandle, request: &Request, context: &CallContext<'_>) -> Result<Value> {
    let permissions = library_permissions(&request.method).ok_or_else(|| HostError::invalid("Unknown collection playback method"))?;
    dispatch_with_permissions(app, request, context, permissions)
}

pub fn dispatch_with_permissions(
    app: &AppHandle,
    request: &Request,
    context: &CallContext<'_>,
    permissions: &'static [&'static str],
) -> Result<Value> {
    let input: PlayCollection = serde_json::from_value(request.params.clone())
        .map_err(|_| HostError::invalid("Invalid collection playback parameters"))?;
    let origin = origin(&request.method, input.source, &input.query)?;
    let engine = app.state::<Domains>();
    let control = Control::from_remote(context);
    if input.track.is_none() && origin.is_none() {
        return Err(HostError::invalid("A collection source or track is required"));
    }
    let host = app.state::<HostState>();
    let binding = &context.access.consumer_binding;
    let request_number = authorized_all(&host.lifecycle, binding, permissions, || {
        context.check()?;
        player::begin_collection_request(app).map_err(playback_error)
    })?;
    let play = |method: &str, operation, origin, version| {
        let playback_request = Request { method: method.into(), params: json!({}), ..request.clone() };
        let guard = CollectionGuard { request: request_number, version };
        playback_transport::dispatch_collection(app, &playback_request, context, origin, Some(guard), Some(operation))
    };
    if let Some(track) = input.track {
        let selected_source = player::collection_track_source(&track);
        let (_, played_version) = play("playback.play", Operation::Play { track }, None, None)?;
        if let (Some(origin), Some(version)) = (origin, played_version) {
            let app = app.clone();
            let binding = binding.clone();
            let deadline = context.deadline;
            let guard = CollectionGuard { request: request_number, version: Some(version) };
            crate::runtime::spawn_blocking(move || {
                if let Err(error) = update_after_play(&app, &binding, permissions, deadline, origin, guard, &selected_source) {
                    if error.code != ErrorCode::Cancelled {
                        eprintln!("[playback] collection update failed: {}", error.message);
                    }
                }
            });
        }
    } else if let Some(origin) = origin {
        let (current_origin, version, mode, queued_count) = player::queue_origin_version(app).map_err(playback_error)?;
        let same_origin = current_origin.as_ref() == Some(&origin);
        if same_origin && collection_count::count(&engine, &origin, &control)? == queued_count {
            if queued_count == 0 { return Ok(Value::Null); }
            play("playback.restartCollection", Operation::RestartCollection {}, None, Some(version))?;
            return Ok(Value::Null);
        }
        let tracks = load_tracks(&engine, &origin, &control)?;
        if tracks.is_empty() {
            if same_origin {
                let guard = CollectionGuard { request: request_number, version: Some(version) };
                replace(app, binding, permissions, tracks, origin, guard, None, || context.check())?;
            }
            return Ok(Value::Null);
        }
        let settings = behavior::read(app)?;
        let start_position = MediaSeconds::try_from(0.0).map_err(HostError::invalid)?;
        play("playback.start", Operation::Start {
            tracks,
            requested_source: None,
            playback_mode: mode,
            seamless_playback: settings["seamlessPlayback"].as_bool().unwrap_or(false),
            crossfade_playback: settings["crossfadePlayback"].as_bool().unwrap_or(false),
            crossfade_duration_ms: 3000,
            start_position,
        }, Some(origin), Some(version))?;
    }
    Ok(Value::Null)
}
