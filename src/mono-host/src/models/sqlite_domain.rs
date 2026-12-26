//! Native-only declarations. These types are not Remote payloads or authorization grants.
use crate::models::plugin_host::Result;

#[derive(Clone,Copy,Debug,PartialEq,Eq,Hash)]
pub enum DomainId {
    Library, LibraryDirectories, Playlists, Favorites, PlaybackSession, Downloads,
    SearchHistory, PluginCatalog, PluginConfig, PluginRecords, MediaRecovery,
    OperationHistory, HostSchema,
}
#[derive(Clone,Copy,Debug,PartialEq,Eq)]
pub enum Owner { Library, Playback, Downloads, Host }
impl DomainId {
    pub const fn owner(self)->Owner {
        match self {
            Self::Library|Self::LibraryDirectories|Self::Playlists|Self::Favorites=>Owner::Library,
            Self::PlaybackSession=>Owner::Playback,
            Self::Downloads=>Owner::Downloads,
            _=>Owner::Host,
        }
    }
    /// Existing markers only; unversioned business tables use structural validation.
    pub const fn format_version(self)->Option<u32> {
        match self { Self::HostSchema=>Some(9),Self::OperationHistory=>Some(1),_=>None }
    }
}
#[derive(Clone,Copy,Debug,PartialEq,Eq,Hash)]
pub enum TableId {
    Tracks, ImportedTracks, LibraryDirectories, Playlists, PlaylistTracks, Favorites,
    PlaybackSession, DownloadRecords, SearchHistory, Packages, RetainedData, Previous,
    Config, Records, StorageClock, StorageChanges, StorageAllowance, Values, Media,
    Operations, OperationMeta, HostMeta,
}
#[derive(Clone,Copy,Debug,PartialEq,Eq)]
pub enum TableUse { Managed, RetainedOnly }
pub struct TableDeclaration {
    pub id:TableId,
    pub sql_name:&'static str,
    pub domain:DomainId,
    pub usage:TableUse,
}
#[derive(Clone,Copy,Debug,PartialEq,Eq)]
pub enum OperationMode { ReadOnly, WriteTransaction }
pub struct OperationDeclaration {
    pub name:&'static str,
    /// A closed set declared by a compiled adapter, never supplied by the caller.
    pub domains:&'static [DomainId],
    pub reads:&'static [TableId],
    pub writes:&'static [TableId],
    pub mode:OperationMode,
}
pub trait DomainOperation {
    type Input;
    type Output;
    const DECLARATION:&'static OperationDeclaration;
    fn validate(input:&Self::Input)->Result<()>;
}

pub struct TrackIdentity {pub id:i64,pub path:String}
pub enum TrackChange {
    Metadata{identity:TrackIdentity,title:String,artist:Option<String>,album:Option<String>},
    Duration{identity:TrackIdentity,duration:u64},
    Cover{path:String,artwork:Option<String>},
    CoverForTrack{identity:TrackIdentity,artwork:Option<String>},
    RepairThumbnail{identity:TrackIdentity,previous:String,artwork:String},
    LastPlayed{path:String,timestamp:i64},
}
#[derive(serde::Serialize, serde::Deserialize)]
pub struct ScannedTrack {
    pub track: crate::models::Track,
    // A failed cover read leaves the previous artwork and fingerprint intact.
    pub fingerprint: Option<String>,
}
pub struct ScanCommit {pub root:std::path::PathBuf,pub scan_id:String,pub tracks:Vec<ScannedTrack>}
#[derive(serde::Deserialize)]
#[serde(rename_all="camelCase",deny_unknown_fields)]
pub struct LibraryStatisticsQuery {pub directories:Vec<String>,pub query:String,pub unknown_artist:String}
pub struct SearchHistoryUpdate {pub action:String,pub keyword:String,pub limit:u32}

mod collections;
pub use collections::CollectionMutation;
mod media;
pub use media::MediaIntent;
mod catalog;
pub use catalog::{StoredPackageRow,StoredCatalog,PackageKey,PackageAuthorization,PackageInstall};

mod operations;
pub use operations::{OperationKey,OperationIssue,OperationUpdate};

mod records;
pub use records::{RecordRuntime,RecordOperation};
