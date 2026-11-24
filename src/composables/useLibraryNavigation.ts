import { computed, onScopeDispose, shallowRef, watch, type ShallowRef } from 'vue';
import { DEFAULT_NAVIGATION, type NavigationService, type NavigationSnapshot } from '../../packages/plugin-contracts/src/navigation';
export type { AppView, LibraryCollection, LibraryFilter } from '../../packages/plugin-contracts/src/navigation';

/** Stable UI refs backed by the navigation plugin, including provider replacement. */
export function useLibraryNavigation(getDefaultArtistName: () => string | null, service: ShallowRef<NavigationService | undefined>) {
  const snapshot = shallowRef(DEFAULT_NAVIGATION);
  let active = true;
  const stop = watch(service, (navigation, _previous, cleanup) => {
    snapshot.value = navigation?.getSnapshot() ?? DEFAULT_NAVIGATION;
    if (navigation) cleanup(navigation.subscribe(() => { snapshot.value = navigation.getSnapshot(); }));
  }, { immediate: true, flush: 'sync' });
  onScopeDispose(() => { active = false; stop(); });
  function required() {
    if (!active || !service.value) throw new Error('Navigation service is unavailable');
    return service.value;
  }
  function field<K extends keyof NavigationSnapshot>(key: K) {
    return computed({
      get: () => snapshot.value[key],
      set: (value: NavigationSnapshot[K]) => { if (active) service.value?.update({ [key]: value }); },
    });
  }
  return {
    activeView: field('activeView'), activeCollection: field('activeCollection'),
    activeLibraryFilter: field('activeLibraryFilter'), isLibraryPanelMode: field('isLibraryPanelMode'),
    isSettingsOpen: field('isSettingsOpen'), activeFolderPath: field('activeFolderPath'),
    activePlaylistId: field('activePlaylistId'), activeArtistName: field('activeArtistName'),
    openLibraryView: () => required().openLibraryView(),
    openDiscoverView: () => required().openDiscoverView(),
    openFavoritesView: () => required().openFavoritesView(),
    openFolder: (path: string) => required().openFolder(path),
    openRecentAddedInLibrary: () => required().openRecentAddedInLibrary(),
    openRecentPlayedInLibrary: () => required().openRecentPlayedInLibrary(),
    openRecentAdded: () => required().openRecentAdded(),
    openRecentPlayed: () => required().openRecentPlayed(),
    openArtistsView: () => required().openArtistsView(getDefaultArtistName()),
    openSettingsView: () => required().openSettingsView(),
    openThemeView: () => required().openThemeView(),
    openPluginsView: () => required().openPluginsView(),
    openDownloadsView: () => required().openDownloadsView(),
    openPlaylistView: (id: string) => required().openPlaylistView(id),
    openArtistFromTrack: (name: string) => required().openArtistFromTrack(name),
    selectArtist: (name: string) => required().selectArtist(name),
  };
}
