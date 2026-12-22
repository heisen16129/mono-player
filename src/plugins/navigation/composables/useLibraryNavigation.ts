import { computed, onScopeDispose, shallowRef, watch, type ShallowRef } from 'vue';
import { DEFAULT_NAVIGATION, type NavigationService, type NavigationSnapshot } from '../../../../packages/plugin-contracts/src/navigation';
export type { AppView, LibraryCollection, LibraryFilter } from '../../../../packages/plugin-contracts/src/navigation';

/** Stable UI refs backed by the navigation plugin, including provider replacement. */
export function useLibraryNavigation(service: ShallowRef<NavigationService | undefined>) {
  const snapshot = shallowRef(DEFAULT_NAVIGATION);
  const filter = shallowRef<import('../../../../packages/plugin-contracts/src/navigation').LibraryFilter>('all');
  let active = true;
  const stop = watch(service, (navigation, _previous, cleanup) => {
    snapshot.value = navigation?.getSnapshot() ?? DEFAULT_NAVIGATION;
    filter.value = navigation?.libraryHome.getFilter() ?? 'all';
    if (navigation) {
      const stopNavigation = navigation.subscribe(() => { snapshot.value = navigation.getSnapshot(); });
      const stopLibrary = navigation.libraryHome.subscribe(() => { filter.value = navigation.libraryHome.getFilter(); });
      cleanup(() => { stopNavigation(); stopLibrary(); });
    }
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
    activeLibraryFilter: computed({ get: () => filter.value, set: value => required().libraryHome.selectFilter(value) }), isLibraryPanelMode: field('isLibraryPanelMode'),
    isSettingsOpen: field('isSettingsOpen'), activeFolderPath: field('activeFolderPath'),
    activePlaylistId: field('activePlaylistId'), activeArtistName: field('activeArtistName'),
    openRecentAddedInLibrary: () => {
      required().open('page.library-home');
      required().update({ isLibraryPanelMode: true });
      required().libraryHome.selectFilter('recentAdded');
    },
    openRecentPlayedInLibrary: () => {
      required().open('page.library-home');
      required().update({ isLibraryPanelMode: true });
      required().libraryHome.selectFilter('recentPlayed');
    },
    openRecentAdded: () => {
      required().open('page.library-home');
      required().update({ isLibraryPanelMode: false });
      required().libraryHome.selectFilter('recentAdded');
    },
    openRecentPlayed: () => {
      required().open('page.library-home');
      required().update({ isLibraryPanelMode: false });
      required().libraryHome.selectFilter('recentPlayed');
    },
    selectArtist: (name: string) => required().selectArtist(name),
  };
}
