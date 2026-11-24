export interface PlaylistDialogTarget { readonly id: string; readonly name: string; readonly cover?: string | null }
/** Opaque handles belong to the issuing provider and become stale on dialog changes. */
export interface PlaylistCoverSelection { readonly token: symbol }
export interface PlaylistCoverCropSave {
  readonly token: symbol;
  readonly imagePath: string;
  readonly targetId: string | null;
}
export interface PlaylistDialogsSnapshot<T> {
  readonly session: number;
  readonly isPlaylistDialogOpen: boolean;
  readonly addToPlaylistTrack: T | null;
  readonly newPlaylistName: string;
  readonly newPlaylistCover: string | null;
  readonly editingPlaylistId: string | null;
  readonly isPlaylistCoverCropOpen?: boolean;
  readonly playlistCoverCropImagePath: string;
  readonly playlistCoverCropTargetId: string | null;
  readonly isSavingPlaylistCoverCrop: boolean;
}
export interface PlaylistDialogsService<T> {
  selectCoverFile(): Promise<string | null>;
  getSnapshot(): PlaylistDialogsSnapshot<T>;
  subscribe(listener: () => void): () => void;
  openCreate(): void;
  openRename(playlist: PlaylistDialogTarget): void;
  closeCreate(): void;
  openAdd(track: T): void;
  closeAdd(): void;
  updateDraft(patch: { newPlaylistName?: string; newPlaylistCover?: string | null }): void;
  beginCoverSelection(): PlaylistCoverSelection | null;
  isCoverSelectionCurrent(selection: PlaylistCoverSelection): boolean;
  acceptCoverSelection(selection: PlaylistCoverSelection, imagePath: string, targetId: string | null): boolean;
  openCrop?(imagePath: string, targetId: string | null): void;
  closeCrop(): void;
  beginCropSave(): PlaylistCoverCropSave | null;
  isCropSaveCurrent(operation: PlaylistCoverCropSave): boolean;
  completeCropSave(operation: PlaylistCoverCropSave, cover: string): boolean;
  endCropSave(operation: PlaylistCoverCropSave): void;
}
