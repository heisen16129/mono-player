//! Fixed host-only memory domains and query slots; never accepted from Remote input.
use super::sqlite_domain::Owner;

#[derive(Clone,Copy,PartialEq,Eq,PartialOrd,Ord)]
pub(crate) enum MemoryDomain { Library,Settings,Themes,Lyrics,Artwork }
impl MemoryDomain {
 pub(crate) fn owner(self)->Owner{match self{Self::Library=>Owner::Library,_=>Owner::Host}}
}
#[derive(Clone,Copy,PartialEq,Eq,PartialOrd,Ord)]
pub(crate) enum MemorySlot { Tracks,ArtistTracks,AlbumTracks,FolderTracks,Latest,Recent,Search,Statistics,Favorites,Playlists,Settings,Themes,LocalLyrics,ParsedLyrics,SourceLyrics,ArtworkPalette }
impl MemorySlot {
 pub(crate) fn domain(self)->MemoryDomain{match self{Self::Settings=>MemoryDomain::Settings,Self::Themes=>MemoryDomain::Themes,Self::LocalLyrics|Self::ParsedLyrics|Self::SourceLyrics=>MemoryDomain::Lyrics,Self::ArtworkPalette=>MemoryDomain::Artwork,_=>MemoryDomain::Library}}
}
