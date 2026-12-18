mod read;
mod write;
use crate::plugin_host::library_remote::models::collections::FavoriteList;
use crate::models::plugin_host::Result;
use crate::models::plugin_host::HostError;
use crate::models::plugin_host::ErrorCode;
use crate::models::sqlite_domain::DomainId as D;
use crate::models::sqlite_domain::TableId as T;
use crate::models::sqlite_domain::Owner;
use crate::models::sqlite_domain::OperationDeclaration;
use crate::models::sqlite_domain::OperationMode;
use crate::models::sqlite_domain::DomainOperation;
use crate::models::sqlite_domain::CollectionMutation;
use crate::plugin_host::storage::domain::Domains;
use crate::plugin_host::storage::sqlite::Adapter;
use crate::plugin_host::storage::sqlite::Session;
use crate::plugin_host::storage::sqlite::Control;
use serde_json::Value;

struct Read;
impl DomainOperation for Read {
    type Input=bool;type Output=Value;
    const DECLARATION:&'static OperationDeclaration=&OperationDeclaration{name:"collections.read",domains:&[D::Library,D::Favorites,D::Playlists],reads:&[T::Tracks,T::Favorites,T::Playlists,T::PlaylistTracks],writes:&[],mode:OperationMode::ReadOnly};
    fn validate(_: &bool)->Result<()>{Ok(())}
}
impl Adapter for Read {
    fn execute(session:&Session<'_>,favorite:bool)->Result<Value>{
        if favorite{serde_json::to_value(FavoriteList::from(read::favorites(session)?))}else{serde_json::to_value(read::playlists(session)?)}.map_err(|_|HostError::new(ErrorCode::Internal,"Cannot encode collections"))
    }
}
struct Mutate;
impl DomainOperation for Mutate {
    type Input=CollectionMutation;type Output=(Value,&'static str);
    const DECLARATION:&'static OperationDeclaration=&OperationDeclaration{name:"collections.mutate",domains:&[D::Library,D::Favorites,D::Playlists],reads:&[T::Tracks,T::Favorites,T::Playlists,T::PlaylistTracks],writes:&[T::Favorites,T::Playlists,T::PlaylistTracks],mode:OperationMode::WriteTransaction};
    fn validate(_: &Self::Input)->Result<()>{Ok(())}
}
impl Adapter for Mutate {
    fn execute(session:&Session<'_>,input:CollectionMutation)->Result<Self::Output>{
        let favorite=matches!(&input,CollectionMutation::AddFavorite{..}|CollectionMutation::RemoveFavorite{..});
        write::apply(session,input)?;let result=Read::execute(session,favorite)?;
        use crate::plugin_host::{favorite_host_service, playlist_host_service};
        Ok((result, if favorite { favorite_host_service::CHANGED } else { playlist_host_service::CHANGED }))
    }
}
pub(crate) fn read(engine:&Domains,favorite:bool,control:&Control)->Result<Value>{
    use crate::models::storage_memory::MemorySlot;
    engine.cached(Owner::Library,if favorite{MemorySlot::Favorites}else{MemorySlot::Playlists},Value::Null,control,||engine.run::<Read>(Owner::Library,favorite,control))
}
pub(crate) fn mutate(engine:&Domains,input:CollectionMutation,control:&Control)->Result<(Value,&'static str)>{engine.run::<Mutate>(Owner::Library,input,control)}

struct ReadPlaylist;
impl DomainOperation for ReadPlaylist {
    type Input = Option<String>;
    type Output = Value;
    const DECLARATION: &'static OperationDeclaration = &OperationDeclaration {
        name: "collections.readPlaylist", domains: &[D::Library, D::Playlists],
        reads: &[T::Tracks, T::Playlists, T::PlaylistTracks], writes: &[], mode: OperationMode::ReadOnly,
    };
    fn validate(_: &Self::Input) -> Result<()> { Ok(()) }
}
impl Adapter for ReadPlaylist {
    fn execute(session: &Session<'_>, id: Self::Input) -> Result<Value> {
        match id {
            Some(id) => serde_json::to_value(read::playlist(session, &id)?),
            None => serde_json::to_value(read::playlist_summaries(session)?),
        }.map_err(|_| HostError::new(ErrorCode::Internal, "Cannot encode playlists"))
    }
}
pub(crate) fn read_playlist(engine: &Domains, id: Option<String>, control: &Control) -> Result<Value> {
    engine.run::<ReadPlaylist>(Owner::Library, id, control)
}
