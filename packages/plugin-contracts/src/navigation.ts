export type AppView = 'library' | 'discover' | 'artists' | 'settings' | 'themes' | 'plugins' | 'downloads' | 'plugin-page';
export type LibraryCollection = 'all' | 'favorites';
export type LibraryFilter = 'all' | 'recentAdded' | 'recentPlayed';

export interface NavigationSnapshot {
  readonly activeView: AppView;
  readonly activeCollection: LibraryCollection;
  readonly activeLibraryFilter: LibraryFilter;
  readonly isLibraryPanelMode: boolean;
  readonly isSettingsOpen: boolean;
  readonly activeFolderPath: string | null;
  readonly activePlaylistId: string | null;
  readonly activeArtistName: string | null;
}
export const DEFAULT_NAVIGATION: NavigationSnapshot = Object.freeze({
  activeView: 'library', activeCollection: 'all', activeLibraryFilter: 'all',
  isLibraryPanelMode: true, isSettingsOpen: false,
  activeFolderPath: null, activePlaylistId: null, activeArtistName: null,
});
export interface NavigationService {
  getSnapshot(): NavigationSnapshot;
  subscribe(listener: () => void): () => void;
  update(patch: Partial<NavigationSnapshot>): void;
  openLibraryView(): void;
  openDiscoverView(): void;
  openFavoritesView(): void;
  openFolder(path: string): void;
  openRecentAddedInLibrary(): void;
  openRecentPlayedInLibrary(): void;
  openRecentAdded(): void;
  openRecentPlayed(): void;
  openArtistsView(defaultArtist?: string | null): void;
  openSettingsView(): void;
  openThemeView(): void;
  openPluginsView(): void;
  openDownloadsView(): void;
  openPlaylistView(id: string): void;
  openArtistFromTrack(name: string): void;
  selectArtist(name: string): void;
}
