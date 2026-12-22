//! Methods explicitly available after package-revision trust. A registered
//! Rust endpoint is not automatically a public plugin API.
use crate::models::plugin_host::remote::ProviderRuntime;

pub(crate) const GRANT: &str = "services.public";

pub(crate) fn library_operation(service: &str, method: &str) -> Option<&'static str> {
    use crate::plugin_host::{favorite_host_service, library_remote, playlist_host_service};
    match service {
        library_remote::SERVICE if matches!(method, "list" | "latest" | "recent" | "listArtistTracks" | "listAlbumTracks" | "listFolderTracks" | "overview" | "folderSummaries" | "search" | "statistics") => library_remote::METHODS.iter()
            .find(|(name, operation)| *name == method
                && crate::plugin_host::gateway::library_permissions(operation) == Some(&["library.read"][..]))
            .map(|(_, operation)| *operation),
        favorite_host_service::SERVICE if matches!(method, "favorites" | "addFavorite" | "removeFavorite") => favorite_host_service::METHODS.iter()
            .find(|(name, _)| *name == method).map(|(_, operation)| *operation),
        playlist_host_service::SERVICE if matches!(method, "playlists" | "playlistSummaries" | "playlist" | "createPlaylist" | "renamePlaylist" | "updatePlaylistCover" | "deletePlaylist" | "editPlaylistTracks") => playlist_host_service::METHODS.iter()
            .find(|(name, _)| *name == method).map(|(_, operation)| *operation),
        _ => None,
    }
}

pub(super) fn allows(runtime: ProviderRuntime, service: &str, method: &str, permissions: &[&str]) -> bool {
    runtime == ProviderRuntime::Rust
        && permissions.first() == Some(&super::generic::CALL)
        && library_operation(service, method).is_some()
}
