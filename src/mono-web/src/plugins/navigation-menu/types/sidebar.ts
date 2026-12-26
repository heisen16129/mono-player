import type { AppView, LibraryCollection, LibraryFilter } from '../../navigation/composables/useLibraryNavigation';
import type { Locale } from '../../ui-language/types/locale';

export interface SidebarMainNavLinksProps {
  activeCollection: LibraryCollection;
  activePlaylistId: string | null;
  activeLibraryFilter: LibraryFilter;
  activeView: AppView;
  collapsed: boolean;
  locale: Locale;
}
