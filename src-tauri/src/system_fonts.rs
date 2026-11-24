pub(crate) fn list_system_font_families() -> Result<Vec<String>, String> {
    #[cfg(windows)]
    {
        windows_font_families()
    }
    #[cfg(not(windows))]
    {
        Err("当前平台无法通过桌面接口读取系统字体。".into())
    }
}

#[cfg(windows)]
fn windows_font_families() -> Result<Vec<String>, String> {
    use std::collections::BTreeSet;
    use windows::Win32::{
        Foundation::LPARAM,
        Graphics::Gdi::{DEFAULT_CHARSET, EnumFontFamiliesExW, GetDC, LOGFONTW, ReleaseDC, TEXTMETRICW},
    };

    unsafe extern "system" fn collect(
        font: *const LOGFONTW,
        _: *const TEXTMETRICW,
        _: u32,
        data: LPARAM,
    ) -> i32 {
        // GDI calls this synchronously with a live LOGFONTW and the supplied set pointer.
        let (face, families) = unsafe { (&(*font).lfFaceName, &mut *(data.0 as *mut BTreeSet<String>)) };
        let length = face.iter().position(|&unit| unit == 0).unwrap_or(face.len());
        let name = String::from_utf16_lossy(&face[..length]);
        if !name.is_empty() && !name.starts_with('@') {
            families.insert(name);
        }
        1
    }

    let mut families = BTreeSet::<String>::new();
    let query = LOGFONTW { lfCharSet: DEFAULT_CHARSET, ..Default::default() };
    unsafe {
        let dc = GetDC(None);
        if dc.0.is_null() {
            return Err("无法读取系统字体。".into());
        }
        EnumFontFamiliesExW(dc, &query, Some(collect), LPARAM(&mut families as *mut _ as isize), 0);
        ReleaseDC(None, dc);
    }
    Ok(families.into_iter().collect())
}
