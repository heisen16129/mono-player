export type AppView = 'library' | 'discover' | 'artists' | 'settings' | 'themes' | 'plugins' | 'downloads' | 'plugin-page';
export type LibraryCollection = 'all' | 'favorites';
export type LibraryFilter = 'all' | 'recentAdded' | 'recentPlayed';

export interface NavigationSnapshot {
  readonly activeView: AppView;
  readonly activeCollection: LibraryCollection;
  readonly isLibraryPanelMode: boolean;
  readonly isSettingsOpen: boolean;
  readonly activeFolderPath: string | null;
  readonly activePlaylistId: string | null;
  readonly activeArtistName: string | null;
}
export const DEFAULT_NAVIGATION: NavigationSnapshot = Object.freeze({
  activeView: 'library', activeCollection: 'all',
  isLibraryPanelMode: true, isSettingsOpen: false,
  activeFolderPath: null, activePlaylistId: null, activeArtistName: null,
});
export interface NavigationService {
  registerMainView(key: string, open: (params: import('./ui-slots').SlotProps) => void): () => void;
  open(pageKey: string, params?: import('./ui-slots').SlotProps): void;
  readonly libraryHome: {
    rememberLocation(snapshot: NavigationSnapshot): void;
    openLibrary(snapshot: NavigationSnapshot, navigate: (view: AppView, patch: Partial<NavigationSnapshot>) => void): void;
    getAlbums(): boolean;
    selectAlbums(value: boolean): void;
    getFilter(): LibraryFilter;
    selectFilter(value: LibraryFilter): void;
    subscribe(listener: () => void): () => void;
  };
  getSnapshot(): NavigationSnapshot;
  subscribe(listener: () => void): () => void;
  update(patch: Partial<NavigationSnapshot>): void;
  openLibraryView(): void;
  openDiscoverView(): void;
  openFavoritesView(): void;
  openFolder(path: string): void;
  openArtistsView(defaultArtist?: string | null): void;
  openSettingsView(): void;
  openThemeView(): void;
  openPluginsView(): void;
  openDownloadsView(): void;
  openPlaylistView(id: string): void;
  selectArtist(name: string): void;
}
