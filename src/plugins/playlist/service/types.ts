import type { PlaylistService as BackendPlaylistService } from '../../../../packages/plugin-contracts/src/playlist';
import type { LibraryPlaylist } from '../../../../packages/plugin-contracts/src/library';
import type { SnapshotState } from '../../../plugin-host/state/snapshot';
import type { Track } from '../../../types/music';
import type { MenuService } from '../context-menu/model';

export interface PlaylistService extends BackendPlaylistService {
  playlistSummaries(): Promise<LibraryPlaylist[]>;
  playlist(id: string): Promise<LibraryPlaylist | null>;
  readonly state: SnapshotState<LibraryPlaylist[]>;
  readonly menu: MenuService;
  openAdd(track: Track): void;
}
