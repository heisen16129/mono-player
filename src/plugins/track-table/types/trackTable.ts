import type { Track } from '../../../types/music';
import type { QueueOrigin } from '../../../../packages/plugin-contracts/src/playback';

export type TrackTableRowClass = (track: Track) => string | Record<string, boolean> | null | undefined;
export type TrackTableTrackKey = (track: Track) => string | number;
export type TrackTableFavoriteMatcher = (track: Track) => boolean;

export interface TrackTableActionState {
  canPlayAll: boolean;
  canLocateCurrentTrack: boolean;
}
export interface TrackTableController {
  getActionState(): TrackTableActionState;
  playAll(): Promise<void>;
  locateCurrentTrack(): Promise<void>;
}

export interface TrackTableProps {
  activeTrack: Track | null;
  enableDownloadAction?: boolean;
  extraColumns?: string;
  hideActionHeader?: boolean;
  hideActionsColumn?: boolean;
  enableContextMenu?: boolean;
  menuContext?: string;
  favoriteTrackIds: number[];
  isFavoriteTrack?: TrackTableFavoriteMatcher;
  isPlaying: boolean;
  label: string;
  highlightClass?: string;
  preparingTrackId?: number | null;
  queueOrigin?: QueueOrigin;
  recent?: boolean;
  tracks: Track[];
  scrollable?: boolean;
  showFavoriteAction?: boolean;
  wide?: boolean;
  rowClass?: TrackTableRowClass;
  trackKey?: TrackTableTrackKey;
}

export interface TrackTableSlots {
  extraHead?: () => unknown;
  extraCells?: (props: { track: Track; index: number }) => unknown;
}

export interface TrackTableHeaderProps {
  albumLabel: string;
  artistLabel: string;
  enableDownloadAction?: boolean;
  hideActionHeader?: boolean;
  hideActionsColumn?: boolean;
  showFavoriteAction?: boolean;
  showTrackCovers: boolean;
  showTrackNumbers: boolean;
  titleLabel: string;
}

export interface TrackTableHeaderSlots {
  extraHead?: () => unknown;
}

export interface TrackTableRowProps {
  active: boolean;
  enableDownloadAction?: boolean;
  extraColumns?: string;
  hideActionsColumn?: boolean;
  index: number;
  isFavorite: boolean;
  isPlaying: boolean;
  localMusicLabel: string;
  preparing: boolean;
  rowClass?: TrackTableRowClass;
  showTrackCovers: boolean;
  showTrackNumbers: boolean;
  showFavoriteAction: boolean;
  toggleFavoriteLabel: string;
  track: Track;
  unknownArtistLabel: string;
}

export interface TrackTableRowSlots {
  extraCells?: (props: { track: Track; index: number }) => unknown;
}

export interface TrackTableRowEmits {
  click: [event: MouseEvent, track: Track];
  contextMenu: [event: MouseEvent, track: Track];
}

export interface TrackTableRowListeners {
  onClick: (...args: TrackTableRowEmits['click']) => void;
  onContextMenu: (...args: TrackTableRowEmits['contextMenu']) => void;
}

export interface TrackRowActionsProps {
  enableDownloadAction?: boolean;
  isFavorite: boolean;
  showFavoriteAction: boolean;
  toggleFavoriteLabel: string;
  track: Track;
}
