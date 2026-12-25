//! Local Web RPC listener. Plugin HTTP listeners run in their own processes.
use super::{assembly::State, connection, startup};
use crate::plugin_host::commands::HostState;
use axum::{
    extract::{ConnectInfo, Request, State as Extract},
    http::StatusCode,
    response::{IntoResponse, Response},
    Router,
};
use std::{
    net::{Ipv4Addr, SocketAddr, TcpListener},
    sync::{atomic::{AtomicBool, Ordering}, Arc, Mutex, Weak},
    time::Duration,
};
use tauri::{AppHandle, Manager};
use tokio::sync::oneshot;
use tower::ServiceExt;

type Browser = Arc<Mutex<Option<Router>>>;

#[derive(Clone)]
struct HttpState {
    browser: Browser,
}

struct Listener {
    port: u16,
    browser: Browser,
    _shutdown: oneshot::Sender<()>,
}

#[derive(Default)]
pub(crate) struct SharedHttp {
    listener: Mutex<Option<Listener>>,
    stopping: AtomicBool,
}

impl SharedHttp {
    fn start(&self, app: &AppHandle) -> Result<(u16, Browser), String> {
        let mut current = self.listener.lock().map_err(|_| "HTTP listener state is unavailable")?;
        if self.stopping.load(Ordering::Acquire) {
            return Err("HTTP service is shutting down".into());
        }
        if let Some(listener) = &*current {
            return Ok((listener.port, listener.browser.clone()));
        }
        let port = app.try_state::<startup::Config>()
            .map(|config| Ok(config.address.port()))
            .unwrap_or_else(|| startup::Config::read().map(|config| config.address.port()))?;
        let listener = TcpListener::bind((Ipv4Addr::UNSPECIFIED, port))
            .map_err(|error| format!("Mono HTTP listen failed on {port}: {error}"))?;
        listener.set_nonblocking(true).map_err(|error| error.to_string())?;
        let listener = {
            let _runtime = tauri::async_runtime::handle().inner().enter();
            tokio::net::TcpListener::from_std(listener).map_err(|error| error.to_string())?
        };
        let (shutdown, stopped) = oneshot::channel();
        let browser: Browser = Arc::default();
        let router = Router::new()
            .fallback(browser_request)
            .with_state(HttpState { browser: browser.clone() });
        tauri::async_runtime::spawn(async move {
            if let Err(error) = axum::serve(
                listener, router.into_make_service_with_connect_info::<SocketAddr>(),
            ).with_graceful_shutdown(async { let _ = stopped.await; }).await {
                eprintln!("[mono-http] {error}");
            }
        });
        *current = Some(Listener { port, browser: browser.clone(), _shutdown: shutdown });
        Ok((port, browser))
    }

    pub(crate) fn stop(&self) {
        self.stopping.store(true, Ordering::Release);
        if let Ok(mut listener) = self.listener.lock() {
            listener.take();
        }
    }
}

async fn browser_request(
    Extract(state): Extract<HttpState>,
    ConnectInfo(peer): ConnectInfo<SocketAddr>,
    request: Request,
) -> Response {
    if !peer.ip().is_loopback() {
        return StatusCode::FORBIDDEN.into_response();
    }
    let Ok(routes) = state.browser.lock().map(|current| current.clone()) else {
        return StatusCode::SERVICE_UNAVAILABLE.into_response();
    };
    let Some(routes) = routes else { return StatusCode::NOT_FOUND.into_response() };
    routes.oneshot(request).await.unwrap_or_else(|error| match error {})
}

pub(super) fn start_browser(
    app: &AppHandle, routes: Router, state: State, leases: Vec<Weak<AtomicBool>>,
) -> Result<(), String> {
    let host = app.state::<HostState>();
    let (_, browser) = host.http.start(app)?;
    super::components::listening(app).map_err(|error| error.message)?;
    let mut current = browser.lock().map_err(|_| "Web route state is unavailable")?;
    if current.is_some() {
        return Err("Web routes are already running".into());
    }
    *current = Some(routes);
    drop(current);
    let listening = super::components::leases_for(app, &["mono.web-startup", "mono.webserver"]);
    tauri::async_runtime::spawn(async move {
        let mut next_expiry = std::time::Instant::now() + Duration::from_secs(10);
        while listening.iter().all(|lease| lease.upgrade().is_some_and(|lease| lease.load(Ordering::Acquire))) {
            tokio::time::sleep(Duration::from_millis(100)).await;
            if std::time::Instant::now() >= next_expiry {
                connection::expire(&state);
                next_expiry = std::time::Instant::now() + Duration::from_secs(10);
            }
        }
        if let Ok(mut current) = browser.lock() {
            current.take();
        }
        connection::close_all(&state);
        super::components::retire(&state.app, &leases);
    });
    Ok(())
}
