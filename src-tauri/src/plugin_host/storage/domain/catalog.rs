//! Native ownership catalogue; the executor separately authorizes actual SQL access.
use crate::models::sqlite_domain::{DomainId as D,TableId as T,TableUse as U,TableDeclaration,OperationDeclaration,OperationMode};

const fn table(id:T,sql_name:&'static str,domain:D,usage:U)->TableDeclaration {TableDeclaration{id,sql_name,domain,usage}}
pub(crate) const TABLES:&[TableDeclaration]=&[
    table(T::Tracks,"tracks",D::Library,U::Managed),
    table(T::ImportedTracks,"imported_tracks",D::Library,U::RetainedOnly),
    table(T::LibraryDirectories,"library_directories",D::LibraryDirectories,U::Managed),
    table(T::Playlists,"playlists",D::Playlists,U::Managed),
    table(T::PlaylistTracks,"playlist_tracks",D::Playlists,U::Managed),
    table(T::Favorites,"favorites",D::Favorites,U::Managed),
    table(T::PlaybackSession,"playback_session",D::PlaybackSession,U::Managed),
    table(T::DownloadRecords,"download_records",D::Downloads,U::Managed),
    table(T::SearchHistory,"search_history",D::SearchHistory,U::Managed),
    table(T::Packages,"plugin_host_packages",D::PluginCatalog,U::Managed),
    table(T::RetainedData,"plugin_host_retained_data",D::PluginCatalog,U::Managed),
    table(T::Previous,"plugin_host_previous",D::PluginCatalog,U::RetainedOnly),
    table(T::Config,"plugin_host_config",D::PluginConfig,U::Managed),
    table(T::Records,"plugin_host_records",D::PluginRecords,U::Managed),
    table(T::StorageClock,"plugin_host_storage_clock",D::PluginRecords,U::Managed),
    table(T::StorageChanges,"plugin_host_storage_changes",D::PluginRecords,U::Managed),
    table(T::StorageAllowance,"plugin_host_storage_allowance",D::PluginRecords,U::Managed),
    table(T::Values,"plugin_host_values",D::PluginRecords,U::Managed),
    table(T::Media,"plugin_host_media",D::MediaRecovery,U::Managed),
    table(T::Operations,"plugin_host_operations",D::OperationHistory,U::Managed),
    table(T::OperationMeta,"plugin_host_operation_meta",D::OperationHistory,U::Managed),
    table(T::HostMeta,"plugin_host_meta",D::HostSchema,U::Managed),
];

#[derive(Debug,PartialEq,Eq)]
pub(crate) enum DeclarationError { Empty,DuplicateDomain,DuplicateTable,ReadOnlyWrite,MissingDomain,RetainedTableWrite }
pub(crate) fn validate(operation:&OperationDeclaration)->Result<(),DeclarationError> {
    if operation.name.is_empty() || operation.domains.is_empty() || operation.reads.is_empty() && operation.writes.is_empty() {return Err(DeclarationError::Empty);}
    if operation.mode==OperationMode::ReadOnly && !operation.writes.is_empty(){return Err(DeclarationError::ReadOnlyWrite);}
    for (index,domain) in operation.domains.iter().enumerate(){if operation.domains[..index].contains(domain){return Err(DeclarationError::DuplicateDomain);}}
    for tables in [operation.reads,operation.writes] {
        for (index,id) in tables.iter().enumerate() {
            if tables[..index].contains(id){return Err(DeclarationError::DuplicateTable);}
            let table=TABLES.iter().find(|table|table.id==*id).expect("Closed TableId catalog");
            if !operation.domains.contains(&table.domain){return Err(DeclarationError::MissingDomain);}
            if table.usage==U::RetainedOnly && operation.writes.contains(id){return Err(DeclarationError::RetainedTableWrite);}
        }
    }
    Ok(())
}


