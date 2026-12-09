import type { PlaylistCoverSelection, PlaylistCoverCropSave, PlaylistDialogsService, PlaylistDialogsSnapshot } from '../../../../packages/plugin-contracts/src/playlist-dialogs';

const emptyCrop = { isPlaylistCoverCropOpen: false, playlistCoverCropImagePath: '', playlistCoverCropTargetId: null, isSavingPlaylistCoverCrop: false };
const empty = { ...emptyCrop, isPlaylistDialogOpen: false, addToPlaylistTrack: null, newPlaylistName: '', newPlaylistCover: null, editingPlaylistId: null };
export function createPlaylistDialogsService<T>(selectCover?: () => Promise<string | null>): PlaylistDialogsService<T> & { dispose(): void } {
  let snapshot: PlaylistDialogsSnapshot<T> = Object.freeze({ ...empty, session: 0 });
  let active = true;
  let selection: PlaylistCoverSelection | undefined, selectionSnapshot: PlaylistDialogsSnapshot<T> | undefined;
  let operation: PlaylistCoverCropSave | undefined, operationSnapshot: PlaylistDialogsSnapshot<T> | undefined;
  const listeners = new Set<() => void>();
  function assertActive() { if (!active) throw new Error('Playlist dialogs service has stopped'); }
  function publish(patch: Partial<PlaylistDialogsSnapshot<T>>) {
    assertActive();
    if (Object.entries(patch).every(([key, value]) => snapshot[key as keyof PlaylistDialogsSnapshot<T>] === value)) return snapshot;
    const next = Object.freeze({ ...snapshot, ...patch });
    snapshot = next;
    for (const listener of [...listeners]) listener();
    return next;
  }
  function invalidateCrop() { selection = undefined; selectionSnapshot = undefined; operation = undefined; operationSnapshot = undefined; }
  function transition(patch: Partial<PlaylistDialogsSnapshot<T>>) {
    invalidateCrop(); publish({ ...emptyCrop, ...patch, session: snapshot.session + 1 });
  }
  const selectionCurrent = (handle: PlaylistCoverSelection) => active && selection === handle && selectionSnapshot === snapshot;
  const operationCurrent = (handle: PlaylistCoverCropSave) => active && operation === handle && operationSnapshot === snapshot;
  return {
    async selectCoverFile() { assertActive(); if (!selectCover) throw Error('File selection unavailable'); const path = await selectCover(); return active ? path : null; },
    getSnapshot: () => snapshot,
    subscribe(listener) { assertActive(); listeners.add(listener); return () => { listeners.delete(listener); }; },
    openCreate: () => transition({ isPlaylistDialogOpen: true, editingPlaylistId: null, newPlaylistName: '', newPlaylistCover: null }),
    openRename: playlist => transition({ isPlaylistDialogOpen: true, editingPlaylistId: playlist.id, newPlaylistName: playlist.name, newPlaylistCover: playlist.cover ?? null }),
    closeCreate() { assertActive(); if (!snapshot.isSavingPlaylistCoverCrop) transition({ isPlaylistDialogOpen: false, editingPlaylistId: null, newPlaylistName: '', newPlaylistCover: null }); },
    openAdd: track => transition({ addToPlaylistTrack: track }),
    closeAdd: () => transition({ addToPlaylistTrack: null }),
    updateDraft: patch => publish(patch),
    beginCoverSelection() {
      assertActive(); if (snapshot.isSavingPlaylistCoverCrop) return null;
      selection = Object.freeze({ token: Symbol('playlist-cover-selection') }); selectionSnapshot = snapshot;
      return selection;
    },
    isCoverSelectionCurrent: selectionCurrent,
    acceptCoverSelection(handle, imagePath, targetId) {
      if (!selectionCurrent(handle)) return false;
      selection = undefined; selectionSnapshot = undefined;
      publish({ playlistCoverCropImagePath: imagePath, playlistCoverCropTargetId: targetId }); return true;
    },
    openCrop(imagePath, targetId) {
      assertActive(); if (snapshot.isSavingPlaylistCoverCrop) return;
      transition({ isPlaylistCoverCropOpen: true, playlistCoverCropImagePath: imagePath, playlistCoverCropTargetId: targetId });
    },
    closeCrop() {
      assertActive(); if (snapshot.isSavingPlaylistCoverCrop) return;
      invalidateCrop(); publish(emptyCrop);
    },
    beginCropSave() {
      assertActive(); if (!snapshot.isPlaylistCoverCropOpen || snapshot.isSavingPlaylistCoverCrop) return null;
      selection = undefined; selectionSnapshot = undefined;
      const handle = Object.freeze({ token: Symbol('playlist-cover-save'), imagePath: snapshot.playlistCoverCropImagePath, targetId: snapshot.playlistCoverCropTargetId });
      operation = handle; operationSnapshot = publish({ isSavingPlaylistCoverCrop: true });
      return handle;
    },
    isCropSaveCurrent: operationCurrent,
    completeCropSave(handle, cover) {
      if (!operationCurrent(handle)) return false;
      invalidateCrop();
      publish({ ...emptyCrop, ...(handle.targetId === null ? { newPlaylistCover: cover } : {}) }); return true;
    },
    endCropSave(handle) {
      if (!active || operation !== handle) return;
      operation = undefined; operationSnapshot = undefined; publish({ isSavingPlaylistCoverCrop: false });
    },
    dispose() { if (!active) return; active = false; invalidateCrop(); listeners.clear(); snapshot = Object.freeze({ ...empty, session: snapshot.session + 1 }); },
  };
}
