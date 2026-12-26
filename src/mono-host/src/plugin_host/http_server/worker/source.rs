use super::{stream, transcode, Route};
use axum::{body::Body, http::{header, HeaderMap, Method, StatusCode}, response::{IntoResponse, Response}};
use base64::{engine::general_purpose::STANDARD, Engine};
use reqwest::{redirect::Policy, Url};
use serde::Deserialize;
use std::time::Duration;
use serde_json::json;

#[derive(Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase", rename_all_fields = "camelCase", deny_unknown_fields)]
pub(super) enum Selection {
    Prepared { key: String },
    Remote { url: String },
    Transcoded { key: String },
    Cover { url: String },
}

pub(super) use crate::plugin_host::audio_transcode_service::Audio;

pub(super) enum Media {
    Audio { source: Audio, transcode: Option<transcode::Options>, seek_key: Option<String> },
    Cover { url: Url, resource: Option<CoverLease> },
    Image { content_type: String, bytes: Vec<u8> },
}

pub(super) struct CoverLease {
    route: Route,
    id: String,
}

impl Drop for CoverLease {
    fn drop(&mut self) {
        let host = self.route.registered.host.clone();
        let id = self.id.clone();
        std::thread::spawn(move || { let _ = host("media.releaseCover".into(), json!({"id":id})); });
    }
}

pub(super) fn select_audio(
    source: Audio, transcode: Option<transcode::Options>, seek_key: Option<String>,
) -> Result<Media, StatusCode> {
    if transcode.as_ref().is_some_and(|value| !value.valid())
        || seek_key.as_ref().is_some_and(|key| {
            key.len() != 32 || !key.bytes().all(|byte| byte.is_ascii_hexdigit())
                || !matches!((&source, &transcode), (Audio::File(_), Some(options)) if options.seek > 0.0)
        })
    {
        return Err(StatusCode::BAD_REQUEST);
    }
    Ok(Media::Audio { source, transcode, seek_key })
}

pub(super) fn resolve_nonlocal(route: &Route, selection: Selection) -> Result<Media, StatusCode> {
    match selection {
        Selection::Remote { url } => {
            let url = network_url(&url, route.port())?;
            select_audio(Audio::Remote(url), None, None)
        }
        Selection::Cover { url } => {
            if let Some(data) = url.strip_prefix("data:") {
                return inline_image(data);
            }
            let url = network_url(&url, route.port())?;
            let id = if is_loopback(&url) {
                let reply = (route.registered.host)("media.cover".into(), json!({"url":url.as_str()}));
                if reply["ok"] != true { return Err(StatusCode::FORBIDDEN); }
                Some(reply["data"]["id"].as_str().ok_or(StatusCode::FORBIDDEN)?.to_owned())
            } else { None };
            Ok(Media::Cover { url, resource: id.map(|id| CoverLease { route: route.clone(), id }) })
        }
        Selection::Prepared { .. } | Selection::Transcoded { .. } => Err(StatusCode::BAD_GATEWAY),
    }
}

pub(super) fn network_url(value: &str, listener_port: u16) -> Result<Url, StatusCode> {
    if value.len() > 16 * 1024 {
        return Err(StatusCode::BAD_REQUEST);
    }
    let url = Url::parse(value).map_err(|_| StatusCode::BAD_REQUEST)?;
    if permitted_url(&url, listener_port) {
        Ok(url)
    } else {
        Err(StatusCode::FORBIDDEN)
    }
}

fn is_loopback(url: &Url) -> bool {
    url.host_str().is_some_and(|host| host.eq_ignore_ascii_case("localhost")
        || host.trim_matches(['[', ']']).parse::<std::net::IpAddr>().is_ok_and(|ip| ip.is_loopback()))
}

fn permitted_url(url: &Url, listener_port: u16) -> bool {
    matches!(url.scheme(), "http" | "https") && url.host_str().is_some()
        && url.username().is_empty() && url.password().is_none()
        && url.port_or_known_default() != Some(listener_port)
}

fn inline_image(data: &str) -> Result<Media, StatusCode> {
    let (content_type, encoded) = data.split_once(";base64,").ok_or(StatusCode::BAD_REQUEST)?;
    if !matches!(content_type, "image/png" | "image/jpeg" | "image/webp" | "image/bmp" | "image/gif" | "image/avif")
        || encoded.len() > 16 * 1024 * 1024
    {
        return Err(StatusCode::BAD_REQUEST);
    }
    let bytes = STANDARD.decode(encoded).map_err(|_| StatusCode::BAD_REQUEST)?;
    Ok(Media::Image { content_type: content_type.into(), bytes })
}

pub(super) async fn respond(route: Route, media: Media, method: &Method, headers: &HeaderMap) -> Response {
    match media {
        Media::Audio { source, transcode: Some(options), seek_key } => {
            let transcodes = route.registered.transcodes.clone();
            transcodes.respond(route, source, options, seek_key, method, headers).await
        }
        Media::Audio { source: Audio::File(path), .. } => stream(route, &path, method, headers, None).await,
        Media::Audio { source: Audio::Remote(url), .. } => forward(route, url, method, headers, false, None).await,
        Media::Cover { url, resource } => forward(route, url, method, headers, true, resource).await,
        Media::Image { content_type, bytes } => {
            let length = bytes.len();
            let body = if method == Method::HEAD { Body::empty() } else { Body::from(bytes) };
            response_builder().header(header::CONTENT_TYPE, content_type)
                .header(header::CONTENT_LENGTH, length).body(body)
                .unwrap_or_else(|_| StatusCode::BAD_GATEWAY.into_response())
        }
    }
}

pub(super) fn response_builder() -> axum::http::response::Builder {
    Response::builder().header(header::CACHE_CONTROL, "no-store")
        .header("x-content-type-options", "nosniff")
        .header("content-security-policy", "default-src 'none'; sandbox")
}

async fn forward(
    route: Route, url: Url, method: &Method, headers: &HeaderMap, cover: bool, resource: Option<CoverLease>,
) -> Response {
    if !route.alive() {
        return StatusCode::SERVICE_UNAVAILABLE.into_response();
    }
    let listener_port = route.port();
    let policy = if resource.is_some() {
        Policy::none()
    } else {
        Policy::custom(move |attempt| {
            if attempt.previous().len() < 10 && permitted_url(attempt.url(), listener_port)
                && (!cover || !is_loopback(attempt.url()))
            {
                attempt.follow()
            } else {
                attempt.error("Invalid media redirect")
            }
        })
    };
    let Ok(client) = reqwest::Client::builder().no_proxy().redirect(policy)
        .connect_timeout(Duration::from_secs(5)).read_timeout(Duration::from_secs(30)).build()
    else { return StatusCode::BAD_GATEWAY.into_response() };
    let mut request = client.request(method.clone(), url);
    if let Some(range) = headers.get(header::RANGE) {
        request = request.header(header::RANGE, range);
    }
    let response = tokio::select! {
        result = request.send() => result,
        _ = super::revoked(route.clone()) => return StatusCode::SERVICE_UNAVAILABLE.into_response(),
    };
    let Ok(upstream) = response else { return StatusCode::BAD_GATEWAY.into_response() };
    let status = upstream.status();
    if status.is_redirection() {
        return StatusCode::BAD_GATEWAY.into_response();
    }
    let content_type = upstream.headers().get(header::CONTENT_TYPE).and_then(|value| value.to_str().ok());
    if cover && status.is_success() && !content_type.is_some_and(|value| {
        value.starts_with("image/") && !value.starts_with("image/svg")
    }) {
        return StatusCode::BAD_GATEWAY.into_response();
    }
    let mut reply = response_builder().status(status);
    for header in [header::CONTENT_TYPE, header::CONTENT_LENGTH, header::CONTENT_RANGE, header::ACCEPT_RANGES] {
        if let Some(value) = upstream.headers().get(&header) {
            reply = reply.header(header, value);
        }
    }
    let body = if method == Method::HEAD {
        Body::empty()
    } else {
        Body::from_stream(futures_util::stream::try_unfold((route, upstream, resource), |(route, mut upstream, resource)| async move {
            let chunk = tokio::select! {
                result = upstream.chunk() => result.map_err(std::io::Error::other)?,
                _ = super::revoked(route.clone()) => return Err(std::io::Error::other("Media route revoked")),
            };
            Ok(chunk.map(|chunk| (chunk, (route, upstream, resource))))
        }))
    };
    reply.body(body).unwrap_or_else(|_| StatusCode::BAD_GATEWAY.into_response())
}
