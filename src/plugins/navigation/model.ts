import { DEFAULT_NAVIGATION, type AppView, type LibraryFilter, type NavigationService, type NavigationSnapshot } from '../../../packages/plugin-contracts/src/navigation';

/** Framework-neutral navigation state owned by the navigation plugin instance. */
export function createNavigationService(beginNavigation: () => void = () => {}): NavigationService & { dispose(): void } {
  let snapshot = DEFAULT_NAVIGATION;
  let active = true;
  let libraryReturnState: { view: 'library' | 'downloads'; filter: LibraryFilter; folder: string | null } | null = null;
  const listeners = new Set<() => void>();
  function update(patch: Partial<NavigationSnapshot>) {
    if (!active) throw new Error('Navigation service has stopped');
    if (Object.entries(patch).every(([key, value]) => snapshot[key as keyof NavigationSnapshot] === value)) return;
    snapshot = Object.freeze({ ...snapshot, ...patch });
    for (const listener of [...listeners]) listener();
  }
  function move(view: AppView, patch: Partial<NavigationSnapshot> = {}) {
    if (!active) throw new Error('Navigation service has stopped');
    beginNavigation();
    update({ activeView: view, activeCollection: 'all', activeLibraryFilter: 'all', isLibraryPanelMode: false,
      activeFolderPath: null, activePlaylistId: null, activeArtistName: null, ...patch });
  }
  function rememberLibraryLocation() {
    if (snapshot.activeView === 'downloads' || (snapshot.activeView === 'library' && snapshot.isLibraryPanelMode)) {
      libraryReturnState = { view: snapshot.activeView, filter: snapshot.activeLibraryFilter, folder: snapshot.activeFolderPath };
    }
  }
  return {
    getSnapshot: () => snapshot,
    subscribe(listener) {
      if (!active) throw new Error('Navigation service has stopped');
      listeners.add(listener); return () => { listeners.delete(listener); };
    },
    update(patch) {
      if (!active) throw new Error('Navigation service has stopped');
      if ('activeView' in patch) beginNavigation();
      update(patch);
    },
    openLibraryView() {
      const previous = snapshot.activeView === 'artists' ? libraryReturnState : null;
      move(previous?.view ?? 'library', { isLibraryPanelMode: true,
        activeLibraryFilter: previous?.filter ?? 'all', activeFolderPath: previous?.folder ?? null });
    },
    openDiscoverView: () => move('discover'),
    openFavoritesView: () => move('library', { activeCollection: 'favorites' }),
    openFolder: path => move('library', { isLibraryPanelMode: true, activeFolderPath: path }),
    openRecentAddedInLibrary: () => move('library', { isLibraryPanelMode: true, activeLibraryFilter: 'recentAdded' }),
    openRecentPlayedInLibrary: () => move('library', { isLibraryPanelMode: true, activeLibraryFilter: 'recentPlayed' }),
    openRecentAdded: () => move('library', { activeLibraryFilter: 'recentAdded' }),
    openRecentPlayed: () => move('library', { activeLibraryFilter: 'recentPlayed' }),
    openArtistsView(defaultArtist = null) { rememberLibraryLocation(); move('artists', { activeArtistName: defaultArtist }); },
    openSettingsView() { if (!active) throw new Error('Navigation service has stopped'); beginNavigation(); update({ isSettingsOpen: true }); },
    openThemeView: () => move('themes'),
    openPluginsView: () => move('plugins'),
    openDownloadsView: () => move('downloads'),
    openPlaylistView: id => move('library', { activePlaylistId: id }),
    openArtistFromTrack(name) { rememberLibraryLocation(); move('artists', { isLibraryPanelMode: snapshot.isLibraryPanelMode, activeArtistName: name }); },
    selectArtist: name => update({ activeArtistName: name }),
    dispose() { active = false; listeners.clear(); },
  };
}
