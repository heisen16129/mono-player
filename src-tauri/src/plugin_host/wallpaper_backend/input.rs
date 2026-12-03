use std::sync::{atomic::{AtomicBool, AtomicU64, Ordering}, Mutex};
use tauri::Manager;
use windows_sys::Win32::{Foundation::{LPARAM, LRESULT, WPARAM}, UI::WindowsAndMessaging::*};
static ENABLED: AtomicBool = AtomicBool::new(false);
static HELD: AtomicBool = AtomicBool::new(false);
static GENERATION: AtomicU64 = AtomicU64::new(0);
static APP: Mutex<Option<tauri::AppHandle>> = Mutex::new(None);

pub(crate) fn start(app: &tauri::AppHandle) {
    if ENABLED.swap(true, Ordering::SeqCst) { return; }
    *APP.lock().unwrap() = Some(app.clone());
    let generation = GENERATION.fetch_add(1, Ordering::SeqCst) + 1;
    std::thread::spawn(move || unsafe {
        let hook = SetWindowsHookExW(WH_MOUSE_LL, Some(mouse), std::ptr::null_mut(), 0);
        if hook.is_null() { ENABLED.store(false, Ordering::SeqCst); return; }
        let mut message = MSG::default();
        while ENABLED.load(Ordering::SeqCst) && GENERATION.load(Ordering::SeqCst) == generation {
            while PeekMessageW(&mut message, std::ptr::null_mut(), 0, 0, PM_REMOVE) != 0 {
                TranslateMessage(&message); DispatchMessageW(&message);
            }
            std::thread::sleep(std::time::Duration::from_millis(4));
        }
        UnhookWindowsHookEx(hook);
    });
}
pub(crate) fn stop() { ENABLED.store(false, Ordering::SeqCst); HELD.store(false, Ordering::SeqCst); GENERATION.fetch_add(1, Ordering::SeqCst); }
unsafe extern "system" fn mouse(code: i32, kind: WPARAM, data: LPARAM) -> LRESULT {
    if code >= 0 && ENABLED.load(Ordering::SeqCst) {
        let event = unsafe { &*(data as *const MSLLHOOKSTRUCT) };
        let hit = unsafe { GetAncestor(WindowFromPoint(event.pt), GA_ROOT) };
        let mut class = [0u16; 64];
        let count = unsafe { GetClassNameW(hit, class.as_mut_ptr(), 64) };
        let desktop = matches!(String::from_utf16_lossy(&class[..count.max(0) as usize]).as_str(), "WorkerW" | "Progman");
        let up = kind as u32 == WM_LBUTTONUP;
        if desktop || (HELD.load(Ordering::SeqCst) && (up || kind as u32 == WM_MOUSEMOVE)) {
            if kind as u32 == WM_LBUTTONDOWN { HELD.store(true, Ordering::SeqCst); }
            if up { HELD.store(false, Ordering::SeqCst); }
            if let Some(app) = APP.lock().ok().and_then(|app| app.clone()) {
                if let Some(window) = app.get_webview_window("main") {
                    let mut point = windows::Win32::Foundation::POINT { x: event.pt.x, y: event.pt.y };
                    if let Ok(hwnd) = window.hwnd() {
                        if !unsafe { windows::Win32::Graphics::Gdi::ScreenToClient(windows::Win32::Foundation::HWND(hwnd.0), &mut point) }.as_bool() { return unsafe { CallNextHookEx(std::ptr::null_mut(), code, kind, data) }; }
                        let scale = window.scale_factor().unwrap_or(1.0);
                        let (event_type, button, buttons) = match kind as u32 {
                            WM_MOUSEMOVE => ("mouseMoved", if HELD.load(Ordering::SeqCst) { "left" } else { "none" }, if HELD.load(Ordering::SeqCst) { 1 } else { 0 }),
                            WM_LBUTTONDOWN => ("mousePressed", "left", 1),
                            WM_LBUTTONUP => ("mouseReleased", "left", 0),
                            WM_MOUSEWHEEL | WM_MOUSEHWHEEL => ("mouseWheel", "none", 0),
                            _ => return unsafe { CallNextHookEx(std::ptr::null_mut(), code, kind, data) },
                        };
                        let mut params = serde_json::json!({"type":event_type,"x":point.x as f64 / scale,"y":point.y as f64 / scale,"button":button,"buttons":buttons,"clickCount":if button == "left" {1} else {0}});
                        if event_type == "mouseWheel" {
                            let delta = (event.mouseData >> 16) as i16 as f64 / 120.0 * 100.0;
                            params["deltaX"] = serde_json::json!(if kind as u32 == WM_MOUSEHWHEEL {delta} else {0.0});
                            params["deltaY"] = serde_json::json!(if kind as u32 == WM_MOUSEWHEEL {-delta} else {0.0});
                        }
                        let json = params.to_string();
                        let _ = window.with_webview(move |view| unsafe {
                            if let Ok(core) = view.controller().CoreWebView2() {
                                let method: Vec<u16> = "Input.dispatchMouseEvent".encode_utf16().chain(Some(0)).collect();
                                let json: Vec<u16> = json.encode_utf16().chain(Some(0)).collect();
                                let _ = core.CallDevToolsProtocolMethod(windows::core::PCWSTR(method.as_ptr()), windows::core::PCWSTR(json.as_ptr()), None);
                            }
                        });
                    }
                }
            }
        }
    }
    unsafe { CallNextHookEx(std::ptr::null_mut(), code, kind, data) }
}
