use tauri::{
    AppHandle, Manager, PhysicalPosition, WebviewUrl, WebviewWindowBuilder, WindowEvent,
};

pub(crate) fn hide_main_window_to_tray(app: AppHandle) -> Result<(), String> {
    let Some(window) = app.get_webview_window("main") else {
        return Err("main window not found".to_string());
    };

    window.hide().map_err(|err| err.to_string())
}

pub(crate) fn show_main_window(app: &AppHandle) {
    if let Err(error) = crate::plugin_host::wallpaper_backend::platform::restore_main(app) {
        eprintln!("[lyrics-wallpaper] {:?}", error);
        return;
    }
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        if window.is_minimized().unwrap_or(false) { let _ = window.unminimize(); }
        let _ = window.set_focus();
    }
}

static MAIN_VIEW_REQUEST: std::sync::Mutex<Option<serde_json::Value>> = std::sync::Mutex::new(None);

pub(crate) fn open_main_view(app: &AppHandle, request: serde_json::Value) -> Result<(), String> {
    if request["key"].is_string() {
        *MAIN_VIEW_REQUEST.lock().map_err(|e| e.to_string())? = Some(request);
        show_main_window(app);
        super::emit_main_view_requested(app);
    } else {
        show_main_window(app);
    }
    Ok(())
}

pub(crate) fn take_main_view() -> Result<serde_json::Value, String> {
    Ok(MAIN_VIEW_REQUEST.lock().map_err(|e| e.to_string())?.take().unwrap_or_default())
}

// Each WebView incarnation has its own session. All transitions which touch a
// window run on the desktop UI thread; a retired timer cannot close a new
// popup with the same Tauri label.
const TRAY_IDLE_TIMEOUT: std::time::Duration = std::time::Duration::from_secs(30);
const TRAY_START_TIMEOUT: std::time::Duration = std::time::Duration::from_secs(30);
const TRAY_WIDTH:f64=184.0;
const TRAY_MAX_ITEMS:u64=16;
const TRAY_FOCUS_POLL: std::time::Duration = std::time::Duration::from_millis(100);
type Instant = std::time::Instant;

struct TrayWindowLifetime {
    generation: u64,
    created_at: Instant,
    ready: bool,
    requested: bool,
    hidden_since: Option<Instant>,
    unfocused_checks: u8,
    closing: bool,
    reopen: Option<(f64, f64)>,
    anchor:(f64,f64),
    item_count:u64,
}
impl TrayWindowLifetime {
    fn new(generation: u64, now: Instant) -> Self {
        Self { generation, created_at: now, ready: false, requested: true,
            hidden_since: None, unfocused_checks: 0, closing: false, reopen: None,anchor:(8.0,8.0),item_count:0 }
    }
    fn request(&mut self) {
        self.requested = true;
        self.hidden_since = None;
        self.unfocused_checks = 0;
    }
    fn hidden(&mut self, now: Instant) {
        self.requested = false;
        self.hidden_since.get_or_insert(now);
        self.unfocused_checks = 0;
    }
    fn poll(&mut self, now: Instant, visible: bool, focused: bool) -> TrayPoll {
        if self.closing { return TrayPoll::Stop; }
        if !self.ready {
            return if now.duration_since(self.created_at) >= TRAY_START_TIMEOUT { TrayPoll::Close } else { TrayPoll::Wait };
        }
        if !visible {
            self.hidden(now);
            return if self.hidden_since.is_some_and(|at| now.duration_since(at) >= TRAY_IDLE_TIMEOUT) {
                TrayPoll::Close
            } else { TrayPoll::Idle };
        }
        self.hidden_since = None;
        if focused { self.unfocused_checks = 0; }
        else {
            self.unfocused_checks = self.unfocused_checks.saturating_add(1);
            if self.unfocused_checks >= 3 { return TrayPoll::Hide; }
        }
        TrayPoll::Wait
    }
}
#[derive(Debug, PartialEq, Eq)]
enum TrayPoll { Wait, Idle, Hide, Close, Stop }
struct TrayLifetime { sequence: u64, current: Option<TrayWindowLifetime> }
impl TrayLifetime {
    const fn new() -> Self { Self { sequence: 0, current: None } }
    fn create(&mut self, now: Instant) -> u64 {
        self.sequence = self.sequence.wrapping_add(1);
        self.current = Some(TrayWindowLifetime::new(self.sequence, now));
        self.sequence
    }
    fn get(&mut self, generation: u64) -> Option<&mut TrayWindowLifetime> {
        self.current.as_mut().filter(|window| window.generation == generation)
    }
    fn retired(&mut self, generation: u64) -> Option<(f64, f64)> {
        if self.get(generation).is_none() { return None; }
        self.current.take().and_then(|window| window.reopen)
    }
}
static TRAY_LIFETIME: std::sync::Mutex<TrayLifetime> = std::sync::Mutex::new(TrayLifetime::new());

fn focus_tray_menu(window: &tauri::WebviewWindow) -> Result<(), String> {
    window.show().map_err(|error| error.to_string())?;
    #[cfg(windows)]
    unsafe {
        let hwnd = window.hwnd().map_err(|error| error.to_string())?.0;
        windows_sys::Win32::UI::WindowsAndMessaging::SetForegroundWindow(hwnd as _);
    }
    window.set_focus().map_err(|error| error.to_string())
}

pub(crate) fn show_tray_menu_window(app: &AppHandle, x: f64, y: f64) -> Result<(), String> {
    // This handler is called by the native tray icon's right-click event.
    // Nothing is allocated at application startup.
    let existing = app.get_webview_window("tray-menu");
    let (generation, ready) = {
        let mut state = TRAY_LIFETIME.lock().map_err(|_| "Tray menu lifecycle unavailable")?;
        if state.current.is_none() && existing.is_some() {
            // A Destroyed event may arrive before Tauri removes the old label.
            // Never mark that retired WebView as the new incarnation.
            let generation = state.sequence;
            drop(state);
            defer_tray_reopen(app.clone(), generation, x, y);
            return Ok(());
        }
        if let Some(current) = state.current.as_mut() {
            if current.closing {
                current.reopen = Some((x, y));
                return Ok(());
            }
            if existing.is_some() {
                current.request();
                (current.generation, current.ready)
            } else { (state.create(Instant::now()), false) }
        } else { (state.create(Instant::now()), false) }
    };
    if let Err(error) = create_tray_menu_window(app, x, y, generation, ready, existing) {
        if app.get_webview_window("tray-menu").is_none() {
            if let Ok(mut state) = TRAY_LIFETIME.lock() { state.retired(generation); }
        }
        return Err(error);
    }
    Ok(())
}

fn tray_geometry(x:f64,y:f64,count:u64)->(f64,PhysicalPosition<i32>){
    let height=304.0+33.0*count.min(TRAY_MAX_ITEMS) as f64;
    (height,PhysicalPosition::new((x-TRAY_WIDTH-10.0).max(8.0) as i32,(y-height-10.0).max(8.0) as i32))
}
fn resize_tray(window:&tauri::WebviewWindow,x:f64,y:f64,count:u64)->Result<(),String>{
    let (height,position)=tray_geometry(x,y,count);
    window.set_size(tauri::LogicalSize::new(TRAY_WIDTH,height)).map_err(|e|e.to_string())?;
    window.set_position(position).map_err(|e|e.to_string())
}

fn create_tray_menu_window(app: &AppHandle, x: f64, y: f64, generation: u64, ready: bool,
    existing: Option<tauri::WebviewWindow>) -> Result<(), String> {
    // Never make a synchronous Host call on the native UI thread for menu
    // size. The Client supplies its authorized contribution count on ready.
    let count={let mut state=TRAY_LIFETIME.lock().map_err(|_|"Tray menu lifecycle unavailable")?;let current=state.get(generation).ok_or("Tray menu unavailable")?;current.anchor=(x,y);current.item_count};
    let (height,position)=tray_geometry(x,y,count);
    if let Some(window)=existing{
        resize_tray(&window,x,y,count)?;
        if ready{focus_tray_menu(&window)?;}
        return Ok(());
    }

    crate::ipc::register_window(app,"tray-menu",mono_ipc_protocol::desktop::WindowScope::Tray)?;
    let result = crate::paths::webview(WebviewWindowBuilder::new(
        app, "tray-menu", WebviewUrl::App("index.html?tray=1".into()),
    ))
    .title("Mono Player").inner_size(TRAY_WIDTH, height)
    .position(position.x as f64, position.y as f64)
    .resizable(false).maximizable(false).minimizable(false).decorations(false)
    .transparent(true).always_on_top(true).skip_taskbar(true).shadow(false)
    .visible(false).focused(false).build();
    let window=match result{Ok(window)=>window,Err(error)=>{crate::ipc::unregister_window(app,"tray-menu");return Err(error.to_string());}};

    let app_handle = app.clone();
    window.on_window_event(move |event| match event {
        WindowEvent::Focused(false) => {
            // Construction starts hidden and unfocused. Never dismiss the
            // pending first-open request while its Client is still loading.
            if let Some(window) = app_handle.get_webview_window("tray-menu") {
                let ready = TRAY_LIFETIME.lock().ok().and_then(|mut state| state.get(generation).map(|w| w.ready && !w.closing)).unwrap_or(false);
                if ready && window.is_visible().unwrap_or(false) {
                    let _ = hide_tray_menu(&window, generation);
                }
            }
        }
        WindowEvent::Destroyed => {
            let reopen = TRAY_LIFETIME.lock().ok().and_then(|mut state| state.retired(generation));
            // The normal Destroyed event also revokes the old tray Client in
            // the Host. Reopen only after Tauri has finished removing it.
            if let Some((x, y)) = reopen {
                defer_tray_reopen(app_handle.clone(), generation, x, y);
            }
        }
        _ => {}
    });
    monitor_tray_menu(app.clone(), generation);
    Ok(())
}

fn defer_tray_reopen(app: AppHandle, generation: u64, x: f64, y: f64) {
    // On the UI thread Tauri may execute run_on_main_thread immediately;
    // yield to the native Destroyed handler before reusing the label.
    tauri::async_runtime::spawn(async move {
        for _ in 0..40 {
            tokio::time::sleep(std::time::Duration::from_millis(25)).await;
            let (send, recv) = tokio::sync::oneshot::channel();
            let apply = app.clone();
            if app.run_on_main_thread(move || {
                let unchanged = TRAY_LIFETIME.lock().map(|state|
                    state.sequence == generation && state.current.is_none()).unwrap_or(false);
                let retry = unchanged && apply.get_webview_window("tray-menu").is_some();
                if unchanged && !retry {
                    if let Err(error) = show_tray_menu_window(&apply, x, y) { eprintln!("[tray-menu] reopen failed: {error}"); }
                }
                let _ = send.send(retry);
            }).is_err() { break; }
            if !matches!(recv.await, Ok(true)) { break; }
        }
    });
}

fn hide_tray_menu(window: &tauri::WebviewWindow, generation: u64) -> Result<(), String> {
    // Do not hold the lifecycle mutex across native window operations.
    window.hide().map_err(|error| error.to_string())?;
    if let Ok(mut state) = TRAY_LIFETIME.lock() {
        if let Some(current) = state.get(generation) {
            if !current.closing { current.hidden(Instant::now()); }
        }
    }
    Ok(())
}

fn poll_tray_menu(app: &AppHandle, generation: u64) -> Option<std::time::Duration> {
    let Some(window) = app.get_webview_window("tray-menu") else {
        if let Ok(mut state) = TRAY_LIFETIME.lock() { state.retired(generation); }
        return None;
    };
    let visible = window.is_visible().unwrap_or(false);
    let focused = visible && window.is_focused().unwrap_or(false);
    let action = {
        let mut state = TRAY_LIFETIME.lock().ok()?;
        let current = state.get(generation)?;
        let action = current.poll(Instant::now(), visible, focused);
        if action == TrayPoll::Close { current.closing = true; }
        action
    };
    match action {
        TrayPoll::Wait => Some(TRAY_FOCUS_POLL),
        TrayPoll::Idle => Some(std::time::Duration::from_secs(1)),
        TrayPoll::Hide => { let _ = hide_tray_menu(&window, generation); Some(TRAY_FOCUS_POLL) }
        TrayPoll::Close => {
            // Use normal close, not hide/destroy: the Destroyed notification
            // is needed to release the old Host Client and its subscriptions.
            if let Err(error) = window.close() {
                eprintln!("[tray-menu] idle close failed: {error}");
                if let Ok(mut state) = TRAY_LIFETIME.lock() {
                    if let Some(current) = state.get(generation) { current.closing = false; }
                }
                return Some(std::time::Duration::from_secs(1));
            }
            None
        }
        TrayPoll::Stop => None,
    }
}

fn monitor_tray_menu(app: AppHandle, generation: u64) {
    tauri::async_runtime::spawn(async move {
        let mut delay = TRAY_FOCUS_POLL;
        loop {
            tokio::time::sleep(delay).await;
            let (send, recv) = tokio::sync::oneshot::channel();
            let apply = app.clone();
            if app.run_on_main_thread(move || { let _ = send.send(poll_tray_menu(&apply, generation)); }).is_err() { break; }
            match recv.await { Ok(Some(next)) => delay = next, _ => break }
        }
    });
}

fn popup_action_on_main(app: &AppHandle, action: &str,item_count:Option<u64>) -> Result<(), String> {
    let current = TRAY_LIFETIME.lock().map_err(|_| "Tray menu lifecycle unavailable")?
        .current.as_ref().filter(|window| !window.closing).map(|window| window.generation);
    if matches!(action,"ready"|"layout") {
        let count=item_count.filter(|count|*count<=TRAY_MAX_ITEMS).ok_or("Invalid tray item count")?;
        let generation=current.ok_or("Tray menu window unavailable")?;
        let window=app.get_webview_window("tray-menu").ok_or("Tray menu window unavailable")?;
        let (x,y,requested,changed)={
            let mut state=TRAY_LIFETIME.lock().map_err(|_|"Tray menu lifecycle unavailable")?;
            let current=state.get(generation).ok_or("Tray menu window unavailable")?;
            let changed=current.item_count!=count;
            current.item_count=count;
            if action=="ready"{current.ready=true;}
            (current.anchor.0,current.anchor.1,current.requested,changed)
        };
        if action=="ready"||changed{resize_tray(&window,x,y,count)?;}
        if action=="ready"&&requested{focus_tray_menu(&window)?;}
        return Ok(());
    }
    if let (Some(generation), Some(window)) = (current, app.get_webview_window("tray-menu")) {
        hide_tray_menu(&window, generation)?;
    }
    match action {
        "dismiss" => {},
        "show" => open_main_view(app, serde_json::json!({}))?,
        "exit" => app.exit(0),
        _ => return Err("Unknown tray action".into()),
    }
    Ok(())
}

pub(crate) fn popup_action(app: &AppHandle, action: &str, item_count:Option<u64>) -> Result<(), String> {
    // Host platform calls arrive on the IPC blocking pool. Serialize native
    // popup operations with the right-click, focus, and idle-close events.
    let apply = app.clone();
    let action = action.to_owned();
    let (send, recv) = std::sync::mpsc::sync_channel(1);
    app.run_on_main_thread(move || { let _ = send.send(popup_action_on_main(&apply, &action,item_count)); })
        .map_err(|error| error.to_string())?;
    recv.recv_timeout(std::time::Duration::from_secs(5)).map_err(|_| "Tray menu action timed out".to_owned())?
}

#[cfg(test)]
mod lifetime_tests {
    use super::*;
    #[test]
    fn hidden_menu_is_kept_for_thirty_seconds_and_reopening_resets_idle() {
        let start = Instant::now(); let mut state = TrayLifetime::new();
        assert!(state.current.is_none());
        let first = state.create(start);
        let window = state.get(first).unwrap();
        assert_eq!(window.poll(start + std::time::Duration::from_secs(1), false, false), TrayPoll::Wait);
        window.ready = true; window.hidden(start);
        assert_eq!(window.poll(start + TRAY_IDLE_TIMEOUT - std::time::Duration::from_secs(1), false, false), TrayPoll::Idle);
        window.request();
        assert_eq!(window.poll(start + TRAY_IDLE_TIMEOUT, true, true), TrayPoll::Wait);
        let later = start + TRAY_IDLE_TIMEOUT;
        window.hidden(later);
        assert_eq!(window.poll(later + TRAY_IDLE_TIMEOUT, false, false), TrayPoll::Close);
        window.closing = true; window.reopen = Some((20.0, 30.0));
        assert_eq!(state.retired(first), Some((20.0, 30.0)));
        let second = state.create(later + TRAY_IDLE_TIMEOUT);
        assert_ne!(first, second); assert!(state.get(first).is_none());
        assert!(!state.get(second).unwrap().ready);
        assert_eq!(state.retired(first), None); assert!(state.get(second).is_some());
    }
    #[test]
    fn initial_loading_and_focus_fallback_have_bounded_lifetimes() {
        let start = Instant::now(); let mut window = TrayWindowLifetime::new(1, start);
        assert_eq!(window.poll(start + TRAY_START_TIMEOUT, false, false), TrayPoll::Close);
        window.ready = true;
        assert_eq!(window.poll(start, true, false), TrayPoll::Wait);
        assert_eq!(window.poll(start, true, false), TrayPoll::Wait);
        assert_eq!(window.poll(start, true, false), TrayPoll::Hide);
    }
}

pub(crate) fn update_tray_now_playing_in_background(app: &AppHandle, title: String) {
    let app = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        if let Err(error) = update_tray_now_playing_inner(&app, &title) {
            eprintln!("[tray] update now playing failed: {error}");
        }
    });
}

fn update_tray_now_playing_inner(app: &AppHandle, title: &str) -> Result<(), String> {
    let Some(tray) = app.tray_by_id("main-tray") else {
        return Ok(());
    };

    tray.set_tooltip(Some(if title.trim().is_empty() {
        "Mono Player"
    } else {
        title.trim()
    }))
    .map_err(|err| err.to_string())
}
