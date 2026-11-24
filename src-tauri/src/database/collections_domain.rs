mod read;
mod write;
use crate::{models::{FavoriteList,plugin_host::{Result,HostError,ErrorCode},sqlite_domain::{DomainId as D,TableId as T,Owner,OperationDeclaration,OperationMode,DomainOperation,CollectionMutation}},plugin_host::storage::{domain::{Domains},sqlite::{Adapter,Session,Control}}};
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
        Ok((result,if favorite{"favorites-changed"}else{"playlists-changed"}))
    }
}
pub(crate) fn read(engine:&Domains,favorite:bool,control:&Control)->Result<Value>{
    use crate::models::storage_memory::MemorySlot;
    engine.cached(Owner::Library,if favorite{MemorySlot::Favorites}else{MemorySlot::Playlists},Value::Null,control,||engine.run::<Read>(Owner::Library,favorite,control))
}
pub(crate) fn mutate(engine:&Domains,input:CollectionMutation,control:&Control)->Result<(Value,&'static str)>{engine.run::<Mutate>(Owner::Library,input,control)}
