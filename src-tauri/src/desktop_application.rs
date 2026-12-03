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
                                    if let Err(error) = show_tray_menu_window(
                                        tray.app_handle(),
                                        position.x,
                                        position.y,
                                    ) {
                                        eprintln!("[tray-menu] failed to open: {error}");
                                    }
                                }
                                MouseButton::Middle => {}
                            }
                        }
                    })
                    .build(app)?;
            }


    crate::plugin_host::desktop_remote::tray::prepare_tray_menu(app.handle()).map_err(std::io::Error::other)?;
    Ok(())
}
