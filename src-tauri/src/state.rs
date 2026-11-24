use std::sync::Mutex;

pub(crate) struct AppState {
    pub(crate) download_mutation: Mutex<()>,
}
