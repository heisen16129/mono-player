//! Public queries stay in the existing library domain and SQLite backend.
use crate::plugin_host::library_remote::models::library_api::*;
use crate::{models::{plugin_host::{HostError, Result}, sqlite_domain::{DomainOperation, OperationDeclaration, OperationMode, DomainId, TableId, Owner}}, plugin_host::storage::{domain::Domains, sqlite::{Adapter, Session, Control}}};
struct PlaybackTrack;
impl DomainOperation for PlaybackTrack {
    type Input=TrackQuery; type Output=Option<crate::models::Track>;
    const DECLARATION:&'static OperationDeclaration=&OperationDeclaration{name:"library.playbackTrack",domains:&[DomainId::Library],reads:&[TableId::Tracks],writes:&[],mode:OperationMode::ReadOnly};
    fn validate(input:&Self::Input)->Result<()>{if input.track_id>0{Ok(())}else{Err(HostError::invalid("Invalid library track ID"))}}
}
impl Adapter for PlaybackTrack {
    fn execute(session:&Session<'_>,input:TrackQuery)->Result<Self::Output>{
        session.optional("SELECT id,path,title,artist,album,duration,added_at,scan_id,artwork,last_played_at FROM tracks WHERE id=?1",[input.track_id],crate::plugin_host::library_remote::repository::track_mapping::track_from_row)
    }
}
pub(crate) fn playback_track(domains:&Domains,input:TrackQuery,control:&Control)->Result<Option<crate::models::Track>>{domains.run::<PlaybackTrack>(Owner::Library,input,control)}
