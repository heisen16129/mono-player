// Mono-owned terminal lines share the runtime-log sink. The worker protocols
// use explicit io::stdout() writers and are intentionally not intercepted.
#[cfg(not(test))]
macro_rules! eprintln {
    () => { $crate::plugin_host::runtime_log::terminal_line(true, module_path!(), format_args!("")) };
    ($($arg:tt)*) => { $crate::plugin_host::runtime_log::terminal_line(true, module_path!(), format_args!($($arg)*)) };
}
#[cfg(not(test))]
macro_rules! println {
    () => { $crate::plugin_host::runtime_log::terminal_line(false, module_path!(), format_args!("")) };
    ($($arg:tt)*) => { $crate::plugin_host::runtime_log::terminal_line(false, module_path!(), format_args!($($arg)*)) };
}
include!("app_commands.rs");
use tauri::generate_handler;
mod api_response;
mod app_error;
mod database;
mod models;
mod plugin_host;

mod workers;

mod application;
mod app_update;
mod paths;
mod desktop_application;
mod surface;
#[cfg(windows)]
mod cli;
pub use workers::run_worker_from_args;
#[cfg(windows)]
pub use cli::run_cli;
#[cfg(not(windows))]
pub fn run_cli() -> i32 {
    eprintln!("Mono CLI currently supports Windows.");
    1
}

pub fn run() { run_surface(surface::Surface::Desktop); }
pub fn run_web() { run_surface(surface::Surface::Web); }

fn run_surface(surface:surface::Surface) {
    let web_only = surface == surface::Surface::Web;
    let mut context = tauri::generate_context!();
    surface.configure(context.config_mut());
    #[cfg(windows)]
    if !paths::prepare_host(&context.config().identifier, !web_only) { return; }
    let windows = paths::defer_windows(context.config_mut());
    tauri::Builder::default()
        .on_window_event(plugin_host::windows::handle_event)
        .register_asynchronous_uri_scheme_protocol("mono-image", |context, request, responder| {
            if request.uri().path().starts_with("/track-original/") {
                let app = context.app_handle().clone();
                let label = context.webview_label().to_owned();
                tauri::async_runtime::spawn_blocking(move || {
                    responder.respond(plugin_host::storage_files::image_protocol::response(&app, &label, request));
                });
            } else {
                responder.respond(plugin_host::storage_files::image_protocol::response(context.app_handle(), context.webview_label(), request));
            }
        })
        .register_uri_scheme_protocol("mono-plugin", |context, request| {
            plugin_host::pages::response(context.app_handle(),context.webview_label(),request)
        })
        .register_uri_scheme_protocol("wallpaper-frame", |context, request| {
            crate::plugin_host::wallpaper_remote::wallpaper_engine::frame_response(context.app_handle(), request)
        })
        .register_uri_scheme_protocol("wallpaper-web", |context, request| {
            #[cfg(windows)]
            { plugin_host::wallpaper_remote::wallpaper_engine::web_preview::response(context.app_handle(), context.webview_label(), request) }
            #[cfg(not(windows))]
            { let _ = (context, request); tauri::http::Response::builder().status(404).body(Vec::<u8>::new()).unwrap() }
        })
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(app_update::UpdateState::default())
        .setup(move |app| {
            for config in &windows {
                paths::webview(tauri::WebviewWindowBuilder::from_config(app, config)?).build()?;
            }
            application::initialize(app)?;
            #[cfg(windows)]
            if let Err(error) = cli::attach(app.handle(), if web_only { "web" } else { "desktop" }) {
                eprintln!("[cli] local control unavailable: {error}");
            }
            plugin_host::web::start(app.handle()).map_err(std::io::Error::other)?;

            if surface.has_desktop_ui() { desktop_application::initialize(app)?; }
            Ok(())
        })
        .invoke_handler(mono_app_commands!(generate_handler))
        .build(context)
        .expect("error while building tauri application")
        .run(move |app, event| {
            if web_only {
                if let tauri::RunEvent::ExitRequested { code: None, api, .. } = &event { api.prevent_exit(); }
            }
            if matches!(event, tauri::RunEvent::Exit) {
                application::shutdown(app);
            }
        });
}
