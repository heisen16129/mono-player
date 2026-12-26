include!("app_commands.rs");
use tauri::{generate_handler,Manager};
mod app_update;mod plugins;mod plugin_host;mod paths;mod ipc;mod platform;mod wire_types;mod desktop_application;
pub fn run_headless_from_args()->Result<bool,String>{let args=std::env::args().skip(1).collect::<Vec<_>>();if args.first().map(String::as_str)!=Some("--headless"){return Ok(false);}ipc::launch(&args,false,args.iter().any(|v|v=="--foreground"))?;Ok(true)}
pub fn run_web(){if let Err(error)=ipc::launch(&["--headless".into(),"--profile".into(),"all".into()],true,true){eprintln!("{error}");}}
pub fn run(){
    let mut context=tauri::generate_context!();let windows=paths::defer_windows(context.config_mut());
    tauri::Builder::default()
    .on_window_event(|window,event|{if matches!(event,tauri::WindowEvent::Destroyed){if window.label()=="desktop-lyrics"{plugins::window::lyrics_destroyed(window.app_handle());}ipc::unregister_window(window.app_handle(),window.label());}})
    .register_asynchronous_uri_scheme_protocol("mono-image",|context,request,responder|{let app=context.app_handle().clone();let label=context.webview_label().to_owned();tauri::async_runtime::spawn_blocking(move||responder.respond(ipc::resource(&app,&label,"mono-image",request)));})
    .register_asynchronous_uri_scheme_protocol("wallpaper-frame",|context,request,responder|{let app=context.app_handle().clone();let label=context.webview_label().to_owned();tauri::async_runtime::spawn_blocking(move||responder.respond(ipc::resource(&app,&label,"wallpaper-frame",request)));})
    .register_asynchronous_uri_scheme_protocol("wallpaper-web",|context,request,responder|{let app=context.app_handle().clone();let label=context.webview_label().to_owned();tauri::async_runtime::spawn_blocking(move||responder.respond(ipc::resource(&app,&label,"wallpaper-web",request)));})
    .plugin(tauri_plugin_dialog::init()).plugin(tauri_plugin_updater::Builder::new().build()).manage(app_update::UpdateState::default())
    .setup(move|app|{app.manage(plugins::Registry::new()?);let connection=ipc::Connection::connect(app.handle()).map_err(std::io::Error::other)?;app.manage(connection);paths::pin();if let Err(error)=plugins::shortcut::initialize(app.handle()){eprintln!("[shortcut] Desktop configuration unavailable: {}",error.message);}for config in &windows{
        ipc::register_window(app.handle(),&config.label,mono_ipc_protocol::desktop::WindowScope::Application).map_err(std::io::Error::other)?;
        let result=tauri::WebviewWindowBuilder::from_config(app,config).and_then(|builder|paths::webview(builder).build());
        if let Err(error)=result{ipc::unregister_window(app.handle(),&config.label);return Err(error.into());}
    }desktop_application::initialize(app)?;Ok(())})
    .invoke_handler(mono_app_commands!(generate_handler)).build(context).expect("Mono desktop initialization failed")
    .run(|app,event|{if matches!(event,tauri::RunEvent::Exit){plugins::shortcut::shutdown();ipc::shutdown(app);}});
}
