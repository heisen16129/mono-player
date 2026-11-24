//! Select UI assembly before Tauri can create any configured window.
#[derive(Clone,Copy,PartialEq,Eq)]
pub(crate) enum Surface { Desktop, Web }
impl Surface {
    pub(crate) fn has_desktop_ui(self)->bool {self==Self::Desktop}
    pub(crate) fn configure(self,config:&mut tauri::Config) {
        if self==Self::Web {config.app.windows.clear();}
    }
}














