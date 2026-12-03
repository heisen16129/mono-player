import type { DownloadItem, Track } from '../../../types/music';

export interface DownloadItemContextMenuState {
  item: DownloadItem;
  x: number;
  y: number;
}

export interface DownloadItemContextMenuProps {
  menu: DownloadItemContextMenuState;
}

export interface DownloadManagerViewProps {
  activeTrack: Track | null;
  favoriteTrackIds: number[];
  isPlaying: boolean;
}



export interface DownloadManagerContentProps {
  activeTrack: Track | null;
  downloadItemForTrack: (track: Track) => DownloadItem | null;
  emptyMessage: string;
  favoriteTrackIds: number[];
  isPlaying: boolean;
  rowClass: (track: Track) => Record<string, boolean>;
  showFavoriteAction: boolean;
  tracks: Track[];
}


