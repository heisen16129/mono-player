import type { TrackMetadataFormValue } from '../composables/useTrackMetadataForm';
import type { Locale, Track, UserPlaylist } from './music';
import type { PlaylistDialogsService } from '../../packages/plugin-contracts/src/playlist-dialogs';
import type { TrackDialogsService } from '../../packages/plugin-contracts/src/track-dialogs';

export type AppPlaylistDialogsService = PlaylistDialogsService<Track>;
export type AppTrackDialogsService = TrackDialogsService<Track>;

export interface ScanFolderSelection {
  path: string;
  checked: boolean;
}

export interface AppDialogsProps {
  addToPlaylistTrack: Track | null;
  coverCropImagePath: string;
  coverCropTrack: Track | null;
  editingPlaylistId: string | null;
  isCancelingScan: boolean;
  isConfirmingScan: boolean;
  isPlaylistDialogOpen: boolean;
  isSavingCoverCrop: boolean;
  isSavingPlaylistCoverCrop: boolean;
  isSavingTrackMetadata: boolean;
  isScanDialogOpen: boolean;
  locale: Locale;
  metadataEditingTrack: Track | null;
  newPlaylistCover: string | null;
  newPlaylistName: string;
  playlistCoverCropImagePath: string;
  playlists: UserPlaylist[];
  scanFolders: ScanFolderSelection[];
  scanProgressText: string;
  trackMetadataError: string | null;
  tracksForPlaylist: (playlist: UserPlaylist) => Track[];
}

export type AppDialogsHostProps = Pick<AppDialogsProps, 'locale' | 'playlists' | 'tracksForPlaylist'>;
export type AppDialogsHostListeners = Omit<AppDialogsListeners,
  'onChangePlaylistName' | 'onClearPlaylistCover' | 'onOpenCreatePlaylistFromAddDialog' | 'onCloseAddToPlaylistDialog'
  | 'onCloseCreatePlaylistDialog' | 'onClosePlaylistCoverCropDialog' | 'onCloseTrackMetadataDialog' | 'onCloseCoverCropDialog'
  | 'onCloseScanDialog' | 'onUpdateScanFolderChecked'>;

export interface AppDialogsEmits {
  addScanFolder: [];
  addTrackToPlaylist: [track: Track, playlist: UserPlaylist];
  cancelScanFolders: [];
  changePlaylistName: [value: string];
  chooseTrackCoverImage: [];
  choosePlaylistCover: [];
  clearPlaylistCover: [];
  closeAddToPlaylistDialog: [];
  closeCoverCropDialog: [];
  closeCreatePlaylistDialog: [];
  closePlaylistCoverCropDialog: [];
  closeScanDialog: [];
  closeTrackMetadataDialog: [];
  confirmCreatePlaylist: [];
  confirmScanFolders: [];
  openCreatePlaylistFromAddDialog: [];
  removeScanFolder: [path: string];
  saveTrackMetadata: [value: TrackMetadataFormValue];
  saveCoverCrop: [payload: { x: number; y: number; size: number; imageDataUrl?: string }];
  savePlaylistCoverCrop: [payload: { x: number; y: number; size: number; imageDataUrl?: string }];
  updateScanFolderChecked: [path: string, checked: boolean];
}

export interface AppDialogsListeners {
  onAddScanFolder: () => void;
  onAddTrackToPlaylist: (...args: AppDialogsEmits['addTrackToPlaylist']) => void;
  onCancelScanFolders: () => void;
  onChangePlaylistName: (...args: AppDialogsEmits['changePlaylistName']) => void;
  onChooseTrackCoverImage: () => void;
  onChoosePlaylistCover: () => void;
  onClearPlaylistCover: () => void;
  onCloseAddToPlaylistDialog: () => void;
  onCloseCoverCropDialog: () => void;
  onCloseCreatePlaylistDialog: () => void;
  onClosePlaylistCoverCropDialog: () => void;
  onCloseScanDialog: () => void;
  onCloseTrackMetadataDialog: () => void;
  onConfirmCreatePlaylist: () => void;
  onConfirmScanFolders: () => void;
  onOpenCreatePlaylistFromAddDialog: () => void;
  onRemoveScanFolder: (...args: AppDialogsEmits['removeScanFolder']) => void;
  onSaveTrackMetadata: (...args: AppDialogsEmits['saveTrackMetadata']) => void;
  onSaveCoverCrop: (...args: AppDialogsEmits['saveCoverCrop']) => void;
  onSavePlaylistCoverCrop: (...args: AppDialogsEmits['savePlaylistCoverCrop']) => void;
  onUpdateScanFolderChecked: (...args: AppDialogsEmits['updateScanFolderChecked']) => void;
}
