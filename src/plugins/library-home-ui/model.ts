import type { AppView, LibraryFilter, NavigationSnapshot } from '../../../packages/plugin-contracts/src/navigation';

export function createLibraryHomeState() {
  let filter: LibraryFilter = 'all';
  let albums = false;
  let returnLocation: { view: 'library' | 'downloads'; filter: LibraryFilter; folder: string | null } | null = null;
  const listeners = new Set<() => void>();
  return {
    getAlbums: () => albums,
    selectAlbums(value: boolean) {
      if (albums === value) return;
      albums = value;
      for (const listener of [...listeners]) listener();
    },
    rememberLocation(snapshot: NavigationSnapshot) {
      if (snapshot.activeView === 'downloads' || (snapshot.activeView === 'library' && snapshot.isLibraryPanelMode)) {
        returnLocation = { view: snapshot.activeView, filter, folder: snapshot.activeFolderPath };
      }
    },
    openLibrary(snapshot: NavigationSnapshot, navigate: (view: AppView, patch: Partial<NavigationSnapshot>) => void) {
      this.selectAlbums(false);
      const previous = snapshot.activeView === 'artists' ? returnLocation : null;
      navigate(previous?.view ?? 'library', {
        isLibraryPanelMode: true,
        activeFolderPath: previous?.folder ?? null,
      });
      this.selectFilter(previous?.filter ?? 'all');
    },
    getFilter: () => filter,
    selectFilter(value: LibraryFilter) {
      if (filter === value) return;
      filter = value;
      for (const listener of [...listeners]) listener();
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    dispose() { listeners.clear(); },
  };
}
export type LibraryHomeState = ReturnType<typeof createLibraryHomeState>;
