import type { AppView, LibraryCollection, LibraryFilter } from '../../navigation/composables/useLibraryNavigation';

export interface AppPageOutletProps {
  activeArtistName: string | null;
  activeCollection: LibraryCollection;
  activeFolderPath: string | null;
  activeLibraryFilter: LibraryFilter;
  activePlaylistId: string | null;
  activeView: AppView;
  isLibraryPanelMode: boolean;
}

export interface AppPageOutletEmits {
  notify: [message: string, variant?: 'success' | 'error'];
}
