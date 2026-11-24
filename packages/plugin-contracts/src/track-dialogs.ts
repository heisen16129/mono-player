export interface TrackDialogOperation<T> { readonly token: symbol; readonly track: T }
export interface TrackCoverSave<T> extends TrackDialogOperation<T> { readonly imagePath: string }
export interface TrackDialogsSnapshot<T> {
  readonly metadataEditingTrack: T | null;
  readonly isSavingTrackMetadata: boolean;
  readonly trackMetadataError: string | null;
  readonly coverSession: number;
  readonly coverCropTrack: T | null;
  readonly coverCropImagePath: string;
  readonly isSavingCoverCrop: boolean;
}
export interface TrackDialogsService<T> {
  selectCoverFile(): Promise<string | null>;
  getSnapshot(): TrackDialogsSnapshot<T>;
  subscribe(listener: () => void): () => void;
  openMetadata(track: T): void;
  closeMetadata(): void;
  setMetadataError(error: string | null): void;
  beginMetadataSave(): TrackDialogOperation<T> | null;
  isMetadataSaveCurrent(operation: TrackDialogOperation<T>): boolean;
  completeMetadataSave(operation: TrackDialogOperation<T>): boolean;
  endMetadataSave(operation: TrackDialogOperation<T>): void;
  openCover(track: T, imagePath?: string): void;
  closeCover(): void;
  beginCoverSelection(): TrackDialogOperation<T> | null;
  isCoverSelectionCurrent(selection: TrackDialogOperation<T>): boolean;
  acceptCoverSelection(selection: TrackDialogOperation<T>, imagePath: string): boolean;
  beginCoverSave(): TrackCoverSave<T> | null;
  isCoverSaveCurrent(operation: TrackCoverSave<T>): boolean;
  completeCoverSave(operation: TrackCoverSave<T>): boolean;
  endCoverSave(operation: TrackCoverSave<T>): void;
}
