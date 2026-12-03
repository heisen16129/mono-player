import type { PlaylistService as BackendPlaylistService } from '../../../packages/plugin-contracts/src/playlist';
import type { LibraryPlaylist } from '../../../packages/plugin-contracts/src/library';
import type { SnapshotState } from '../../plugin-host/state/snapshot';
export interface PlaylistService extends BackendPlaylistService { readonly state: SnapshotState<LibraryPlaylist[]> }
