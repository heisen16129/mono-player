import type { AppView, LibraryCollection, LibraryFilter } from '../composables/useLibraryNavigation';
import type { Locale } from '../../ui-language/types/locale';
import type { UserPlaylist } from '../../../types/music';

export interface PrimarySidebarProps {
  activeCollection: LibraryCollection;
  activeLibraryFilter: LibraryFilter;
  activePlaylistId: string | null;
  activeView: AppView;
  collapsed: boolean;
  playlists: UserPlaylist[];
}

export interface AppSidebarOutletProps extends PrimarySidebarProps {
  isLibraryPanelMode: boolean;
}

export interface SidebarNavProps extends PrimarySidebarProps {
  locale: Locale;
}
