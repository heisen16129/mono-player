import { computed, onScopeDispose, shallowRef, watch, type ShallowRef } from 'vue';
import type { AppContextMenusService } from '../types/appContextMenus';

/** Compatibility actions and refs backed by the current optional menu plugin. */
export function useContextMenus(service: ShallowRef<AppContextMenusService | undefined>) {
  const snapshot = shallowRef<ReturnType<AppContextMenusService['getSnapshot']>>();
  let active = true;
  const stop = watch(service, (current, _previous, cleanup) => {
    snapshot.value = current?.getSnapshot();
    if (current) cleanup(current.subscribe(() => { snapshot.value = current.getSnapshot(); }));
  }, { immediate: true, flush: 'sync' });
  onScopeDispose(() => { active = false; stop(); });
  return {
    playlistContextMenu: computed(() => snapshot.value?.playlist ?? null),
    trackContextMenu: computed(() => snapshot.value?.track ?? null),
    openPlaylistContextMenu(...args: Parameters<AppContextMenusService['openPlaylist']>) { if (active) service.value?.openPlaylist(...args); },
    openTrackContextMenu(...args: Parameters<AppContextMenusService['openTrack']>) { if (active) service.value?.openTrack(...args); },
    closePlaylistContextMenu() { if (active) service.value?.closePlaylist(); },
    closeTrackContextMenu() { if (active) service.value?.closeTrack(); },
    closeContextMenus() { if (active) service.value?.close(); },
  };
}
