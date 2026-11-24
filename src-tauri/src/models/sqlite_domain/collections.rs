use crate::models::Track;
use serde::Deserialize;
#[derive(Deserialize)]
#[serde(tag="method",content="params",deny_unknown_fields)]
pub(crate) enum CollectionMutation {
    #[serde(rename="library.favorites.add")]
    AddFavorite {track:Track},
    #[serde(rename="library.favorites.remove")]
    RemoveFavorite {id:i64},
    #[serde(rename="library.playlists.create")]
    Create {name:String,cover:Option<String>,tracks:Vec<Track>},
    #[serde(rename="library.playlists.rename")]
    Rename {id:String,name:String},
    #[serde(rename="library.playlists.cover")]
    Cover {id:String,cover:Option<String>},
    #[serde(rename="library.playlists.delete")]
    Delete {id:String},
    #[serde(rename="library.playlists.tracks")]
    Tracks {id:String,tracks:Vec<Track>,add:bool},
}

