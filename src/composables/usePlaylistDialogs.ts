import { computed, onScopeDispose, shallowRef, watch, type ShallowRef } from 'vue';
import type { AppPlaylistDialogsService } from '../types/appDialogs';

/** The dialog plugin owns the draft; this composable binds its live snapshot and actions. */
export function usePlaylistDialogs(service: ShallowRef<AppPlaylistDialogsService | undefined>) {
  const snapshot = shallowRef<ReturnType<AppPlaylistDialogsService['getSnapshot']>>();
  let active = true;
  const stop = watch(service, (current, _previous, cleanup) => {
    snapshot.value = current?.getSnapshot();
    if (current) cleanup(current.subscribe(() => { snapshot.value = current.getSnapshot(); }));
  }, { immediate: true, flush: 'sync' });
  onScopeDispose(() => { active = false; stop(); });
  return {
    addToPlaylistTrack: computed(() => snapshot.value?.addToPlaylistTrack ?? null),
    editingPlaylistId: computed(() => snapshot.value?.editingPlaylistId ?? null),
    isPlaylistDialogOpen: computed(() => snapshot.value?.isPlaylistDialogOpen ?? false),
    playlistCoverCropImagePath: computed(() => snapshot.value?.playlistCoverCropImagePath ?? ''),
    isSavingPlaylistCoverCrop: computed(() => snapshot.value?.isSavingPlaylistCoverCrop ?? false),
    newPlaylistName: computed({ get: () => snapshot.value?.newPlaylistName ?? '', set: value => { if (active) service.value?.updateDraft({ newPlaylistName: value }); } }),
    newPlaylistCover: computed({ get: () => snapshot.value?.newPlaylistCover ?? null, set: value => { if (active) service.value?.updateDraft({ newPlaylistCover: value }); } }),
    openCreatePlaylistDialog() { if (active) service.value?.openCreate(); },
    openCreatePlaylistFromAddDialog() { if (active) service.value?.openCreate(); },
    closeCreatePlaylistDialog() { if (active) service.value?.closeCreate(); },
    closePlaylistCoverCropDialog() { if (active) service.value?.closeCrop(); },
    openAddToPlaylistDialog(...args: Parameters<AppPlaylistDialogsService['openAdd']>) { if (active) service.value?.openAdd(...args); },
    closeAddToPlaylistDialog() { if (active) service.value?.closeAdd(); },
    openRenamePlaylistDialog(...args: Parameters<AppPlaylistDialogsService['openRename']>) { if (active) service.value?.openRename(...args); },
  };
}
