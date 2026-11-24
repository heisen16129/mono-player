#[derive(Default)]
pub(super) struct RecentPlaybackTracker {
    active_path: Option<String>,
}

impl RecentPlaybackTracker {
    pub(super) fn observe(
        &mut self,
        path: Option<&str>,
        playing: bool,
        buffering: bool,
        failed: bool,
    ) -> Option<String> {
        if !playing || failed || path.is_none() {
            self.active_path = None;
            return None;
        }
        if buffering {
            return None;
        }
        let path = path?;
        if self.active_path.as_deref() == Some(path) {
            return None;
        }
        self.active_path = Some(path.to_string());
        Some(path.to_string())
    }
}


