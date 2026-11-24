import type { TrackDialogOperation, TrackCoverSave, TrackDialogsService, TrackDialogsSnapshot } from '../../../packages/plugin-contracts/src/track-dialogs';

const empty = { metadataEditingTrack: null, isSavingTrackMetadata: false, trackMetadataError: null,
  coverCropTrack: null, coverCropImagePath: '', isSavingCoverCrop: false };
export function createTrackDialogsService<T extends object>(selectCover?: () => Promise<string | null>): TrackDialogsService<T> & { dispose(): void } {
  let snapshot: TrackDialogsSnapshot<T> = Object.freeze({ ...empty, coverSession: 0 });
  let active = true;
  let metadataSave: TrackDialogOperation<T> | undefined, selection: TrackDialogOperation<T> | undefined, coverSave: TrackCoverSave<T> | undefined;
  const listeners = new Set<() => void>();
  function assertActive() { if (!active) throw new Error('Track dialogs service has stopped'); }
  function publish(patch: Partial<TrackDialogsSnapshot<T>>) {
    assertActive();
    if (Object.entries(patch).every(([key, value]) => snapshot[key as keyof TrackDialogsSnapshot<T>] === value)) return;
    snapshot = Object.freeze({ ...snapshot, ...patch });
    for (const listener of [...listeners]) listener();
  }
  const metadataCurrent = (handle: TrackDialogOperation<T>) => active && metadataSave === handle;
  const selectionCurrent = (handle: TrackDialogOperation<T>) => active && selection === handle;
  const coverCurrent = (handle: TrackCoverSave<T>) => active && coverSave === handle;
  return {
    async selectCoverFile() { assertActive(); if (!selectCover) throw Error('File selection unavailable'); const path = await selectCover(); return active ? path : null; },
    getSnapshot: () => snapshot,
    subscribe(listener) { assertActive(); listeners.add(listener); return () => { listeners.delete(listener); }; },
    openMetadata(track) { assertActive(); metadataSave = undefined; publish({ metadataEditingTrack: track, isSavingTrackMetadata: false, trackMetadataError: null }); },
    closeMetadata() { assertActive(); if (!snapshot.isSavingTrackMetadata) { metadataSave = undefined; publish({ metadataEditingTrack: null, trackMetadataError: null }); } },
    setMetadataError(error) { assertActive(); if (!snapshot.isSavingTrackMetadata) publish({ trackMetadataError: error }); },
    beginMetadataSave() {
      assertActive(); if (!snapshot.metadataEditingTrack || snapshot.isSavingTrackMetadata) return null;
      const handle = Object.freeze({ token: Symbol('metadata-save'), track: Object.freeze({ ...snapshot.metadataEditingTrack }) as T });
      metadataSave = handle; publish({ isSavingTrackMetadata: true, trackMetadataError: null }); return handle;
    },
    isMetadataSaveCurrent: metadataCurrent,
    completeMetadataSave(handle) {
      if (!metadataCurrent(handle)) return false;
      metadataSave = undefined; publish({ metadataEditingTrack: null, isSavingTrackMetadata: false, trackMetadataError: null }); return true;
    },
    endMetadataSave(handle) { if (metadataCurrent(handle)) { metadataSave = undefined; publish({ isSavingTrackMetadata: false }); } },
    openCover(track, imagePath = '') {
      assertActive(); selection = undefined; coverSave = undefined;
      publish({ coverSession: snapshot.coverSession + 1, coverCropTrack: track, coverCropImagePath: imagePath, isSavingCoverCrop: false });
    },
    closeCover() {
      assertActive(); if (snapshot.isSavingCoverCrop) return;
      selection = undefined; coverSave = undefined;
      publish({ coverSession: snapshot.coverSession + 1, coverCropTrack: null, coverCropImagePath: '' });
    },
    beginCoverSelection() {
      assertActive(); if (!snapshot.coverCropTrack || snapshot.isSavingCoverCrop) return null;
      selection = Object.freeze({ token: Symbol('track-cover-selection'), track: Object.freeze({ ...snapshot.coverCropTrack }) as T }); return selection;
    },
    isCoverSelectionCurrent: selectionCurrent,
    acceptCoverSelection(handle, imagePath) {
      if (!selectionCurrent(handle)) return false;
      selection = undefined; publish({ coverCropImagePath: imagePath }); return true;
    },
    beginCoverSave() {
      assertActive(); if (!snapshot.coverCropTrack || !snapshot.coverCropImagePath || snapshot.isSavingCoverCrop) return null;
      selection = undefined;
      const handle = Object.freeze({ token: Symbol('track-cover-save'), track: Object.freeze({ ...snapshot.coverCropTrack }) as T, imagePath: snapshot.coverCropImagePath });
      coverSave = handle; publish({ isSavingCoverCrop: true }); return handle;
    },
    isCoverSaveCurrent: coverCurrent,
    completeCoverSave(handle) {
      if (!coverCurrent(handle)) return false;
      coverSave = undefined; publish({ coverSession: snapshot.coverSession + 1, coverCropTrack: null, coverCropImagePath: '', isSavingCoverCrop: false }); return true;
    },
    endCoverSave(handle) { if (coverCurrent(handle)) { coverSave = undefined; publish({ isSavingCoverCrop: false }); } },
    dispose() {
      if (!active) return;
      active = false; metadataSave = undefined; selection = undefined; coverSave = undefined; listeners.clear();
      snapshot = Object.freeze({ ...empty, coverSession: snapshot.coverSession + 1 });
    },
  };
}
