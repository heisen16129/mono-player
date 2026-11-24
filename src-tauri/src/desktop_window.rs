use crate::models::plugin_host::desktop_window::Resize;
pub(crate) fn resize(window:&tauri::WebviewWindow,size:Resize,mut active:impl FnMut()->Result<(),String>)->Result<(),String>{
        active()?;size.validate().map_err(|error|error.message)?;
        let Resize{width,height,preserve_center}=size;
        let scale = window.scale_factor().map_err(|e| e.to_string())?;
        let size = window.outer_size().map_err(|e| e.to_string())?;
        let position = window.outer_position().map_err(|e| e.to_string())?;
        let w = (width * scale).round() as i32;
        let h = (height * scale).round() as i32;
        let x = position.x + if preserve_center { (size.width as i32 - w) / 2 } else { 0 };
        let y = position.y + if preserve_center { (size.height as i32 - h) / 2 } else { 0 };
        #[cfg(windows)]
        {
            use windows_sys::Win32::UI::WindowsAndMessaging::{SetWindowPos, SWP_NOACTIVATE, SWP_NOZORDER};
            let hwnd = window.hwnd().map_err(|e| e.to_string())?;
            active()?;
            let ok = unsafe { SetWindowPos(hwnd.0 as _, std::ptr::null_mut(), x, y, w, h, SWP_NOACTIVATE | SWP_NOZORDER) };
            if ok == 0 { return Err(std::io::Error::last_os_error().to_string()); }
        }
        #[cfg(not(windows))]
        {
            active()?;
            window.set_size(tauri::PhysicalSize::new(w as u32, h as u32)).map_err(|e| e.to_string())?;
            window.set_position(tauri::PhysicalPosition::new(x, y)).map_err(|e| e.to_string())?;
        }
        active()?;Ok(())
}


