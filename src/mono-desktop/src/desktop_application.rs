//! Desktop UI assembly; never invoked by the Web entry.
use crate::plugin_host::desktop_remote::tray::{show_main_window,show_tray_menu_window};
use tauri::tray::{MouseButton,MouseButtonState,TrayIconBuilder,TrayIconEvent};
pub(crate) fn initialize(app:&mut tauri::App)->Result<(),Box<dyn std::error::Error>> {
            if let Some(icon) = app.default_window_icon().cloned() {
                TrayIconBuilder::with_id("main-tray")
                    .icon(icon)
                    .show_menu_on_left_click(false)
                    .tooltip("Mono Player")
                    .on_tray_icon_event(|tray, event| {
                        if let TrayIconEvent::Click {
                            button,
                            button_state: MouseButtonState::Up,
                            position,
                            ..
                        } = event
                        {
                            match button {
                                MouseButton::Left => show_main_window(tray.app_handle()),
                                MouseButton::Right => {
                                    open_tray_menu(tray.app_handle(), position.x, position.y);
                                }
                                MouseButton::Middle => {}
                            }
                        }
                    })
                    .build(app)?;
            }


    #[cfg(feature="tray-lifecycle-fixture")]
    install_tray_fixture_driver(app.handle());
    Ok(())
}

fn open_tray_menu(app:&tauri::AppHandle,x:f64,y:f64){
    if let Err(error)=show_tray_menu_window(app,x,y){eprintln!("[tray-menu] failed to open: {error}");}
}

// Explorer refuses to register notification icons in some automated Windows
// sessions. Exercise the identical right-click handler against the real
// WebView and authenticated Host, without adding any route to normal builds.
#[cfg(feature="tray-lifecycle-fixture")]
fn install_tray_fixture_driver(app:&tauri::AppHandle){
    let Some(directory)=std::env::var_os("MONO_TRAY_FIXTURE_DIR") else{return};
    let trigger=std::path::PathBuf::from(directory).join("open-tray.fixture");
    let app=app.clone();
    tauri::async_runtime::spawn(async move{
        loop{
            tokio::time::sleep(std::time::Duration::from_millis(30)).await;
            if std::fs::remove_file(&trigger).is_ok(){
                let apply=app.clone();
                if app.run_on_main_thread(move||open_tray_menu(&apply,800.0,600.0)).is_err(){break;}
            }
        }
    });
}
