import type { LibraryPlaylist, LibraryTrack } from './library';
export interface PlaylistService {
  playlists(): Promise<LibraryPlaylist[]>;
  createPlaylist(name: string, tracks: LibraryTrack[], cover?: string | null): Promise<LibraryPlaylist[]>;
  renamePlaylist(id: string, name: string): Promise<LibraryPlaylist[]>;
  updatePlaylistCover(id: string, cover: string | null): Promise<LibraryPlaylist[]>;
  deletePlaylist(id: string): Promise<LibraryPlaylist[]>;
  editPlaylistTracks(id: string, tracks: LibraryTrack[], add: boolean): Promise<LibraryPlaylist[]>;
  onChanged(listener: () => void | Promise<void>): Promise<() => void>;
}
