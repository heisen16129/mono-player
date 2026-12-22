import type { LibraryCollection, LibraryFilter } from '../../navigation/composables/useLibraryNavigation';
import type { Track } from '../../../types/music';
import type { QueueOrigin } from '../../../../packages/plugin-contracts/src/playback';

export interface WorkspaceViewProps {
  workspacePageKey?: string;
  folderCollection?: boolean;
  coverEntry?: string;
  playlistCover?: string | null;
  activeCollection: LibraryCollection;
  activePlaylistId: string | null;
  activeTrack: Track | null;
  error: string | null;
  favoriteTrackIds: number[];
  isPlaying: boolean;
  preparingTrackId?: number | null;
  libraryFilter: LibraryFilter;
  libraryMeta: { count: number; minutes: number; totalSeconds: number };
  libraryTitle: string;
  isPlaylistView?: boolean;
  modelValue: string;
  tracks: Track[];
}



export interface WorkspaceTrackListProps {
  activeTrack: Track | null;
  emptyMessage: string;
  error: string | null;
  favoriteTrackIds: number[];
  isPlaying: boolean;
  isWideCollection: boolean;
  preparingTrackId: number | null;
  queueOrigin?: QueueOrigin;
  tracks: Track[];
}


